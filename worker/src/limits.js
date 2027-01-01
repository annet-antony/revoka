// Revoka Limits: one signed spending limit that any site can check by its short code.
// Spec: docs/spec-limits.md
//
//   POST /limits                  { lock }                          -> the limit and its code
//   GET  /limits/:code                                              -> what is left
//   POST /limits/:code/check      { total, currency, site? }        -> ALLOW or BLOCK, spends nothing
//   POST /limits/:code/spend      { total, currency, ref, site? }   -> ALLOW (and counted) or BLOCK
//   POST /limits/:code/release    { ref, releaseKey, site? }        -> the purchase did not happen: its money is back
//   GET  /limits/:code/receipts                                     -> the signed, hash-chained log
//
// The limit is a Revoka Lock with action "spend", signed by the visitor's own wallet in
// Revoka's own window. A caller can only use a limit up. Nobody can raise one: that takes
// a new signature from the visitor.
//
// Each limit lives in its own Durable Object, so two purchases at the same moment cannot
// both spend the same money.
import { importJWK, decodeProtectedHeader, calculateJwkThumbprint } from "jose";
import { verifyLock } from "../../packages/revoka-js/src/lock.js";
import { signStamp } from "../../packages/revoka-js/src/stamps.js";
import { appendReceipt } from "../../packages/revoka-js/src/receipts.js";
import { signingKey } from "./signing-key.js";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // no I, L, O or U, which are easy to misread
const CODE = /^RV-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;
const KEEP_MS = 30 * 24 * 3600 * 1000;
const KEEP_STAMP_MS = 365 * 24 * 3600 * 1000;
/** Most log entries one limit keeps, so a caller cannot grow it forever. */
export const MAX_RECEIPTS = 100;
/** Most purchases one limit can take back, so spending and releasing cannot go on forever. */
export const MAX_RELEASES = 20;

const problem = (status, error) => ({ status, body: { ok: false, error } });
const units = (cents) => cents / 100;

/** A money amount as whole cents, or null when it is not one. */
export function toCents(amount) {
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0 || amount > 1e9) return null;
  const cents = Math.round(amount * 100);
  return Math.abs(cents - amount * 100) < 1e-4 ? cents : null;
}

/** The code of a signed Lock. The same Lock always has the same code, so a replay cannot reset a limit. */
export async function codeFor(lock) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(lock)));
  const text = Array.from(hash.slice(0, 12), (b) => ALPHABET[b % 32]).join("");
  return `RV-${text.slice(0, 4)}-${text.slice(4, 8)}-${text.slice(8)}`;
}

/** The site's origin for the log, or undefined when it is not one. */
function siteOrigin(value) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

/** One limit, one wallet's Freeze state, or one record's stamp (stamps.js). Cloudflare runs one instance per name. */
export class LimitLedger {
  constructor(state, env) {
    this.storage = state.storage;
    this.env = env;
    this.queue = Promise.resolve();
  }

  /** Run the requests one at a time: signing a receipt awaits, and two must not interleave. */
  fetch(request) {
    const run = this.queue.then(() => this.handle(request));
    this.queue = run.catch(() => {});
    return run;
  }

  async handle(request) {
    const { op, now, ...args } = await request.json();
    const { status, body } = await this[`op_${op}`](args, now);
    return Response.json(body, { status });
  }

  /** Cloudflare calls this 30 days after the limit was made, or a year after a stamp. */
  async alarm() {
    await this.storage.deleteAll();
  }

  // Freeze state, kept here because every data centre sees a change at once.
  async op_freezeGet() {
    return { status: 200, body: (await this.storage.get("freeze")) || {} };
  }

  async op_freezeSet({ frozen, t }) {
    const current = await this.storage.get("freeze");
    if (current && t <= current.t) return problem(409, "A newer freeze request was already recorded.");
    await this.storage.put("freeze", { frozen, t });
    return { status: 200, body: { frozen, t } };
  }

  async op_stampSet({ fingerprint, issuer }, now) {
    let saved = await this.storage.get("stamp");
    const first = !saved;
    if (first) {
      const key = await signingKey(this.env);
      saved = { stamp: await signStamp({ fingerprint, issuer, now }, key.privateKey, key.kid), at: new Date(Math.floor(now / 1000) * 1000).toISOString() };
      await this.storage.put("stamp", saved);
      await this.storage.setAlarm?.(now + KEEP_STAMP_MS);
    }
    return { status: 200, body: { ok: true, fingerprint, ...saved, first } };
  }

  async op_stampGet({ fingerprint }) {
    const saved = await this.storage.get("stamp");
    return saved ? { status: 200, body: { ok: true, fingerprint, ...saved } } : problem(404, "Revoka has not signed a record with this fingerprint.");
  }

  async op_create({ limit }, now) {
    if (!(await this.storage.get("limit"))) {
      await this.storage.put("limit", { ...limit, spentCents: 0, purchases: {}, releaseKeys: {}, releases: 0 });
      await this.log(limit, "lock.signed", "user", { maxTotal: units(limit.maxCents), currency: limit.currency, maxPurchases: limit.maxPurchases, site: limit.askedBy }, now);
      await this.storage.setAlarm?.(now + KEEP_MS);
    }
    return this.op_get({}, now);
  }

  async op_get(_, now) {
    const limit = await this.storage.get("limit");
    return limit ? { status: 200, body: { ok: true, ...this.summary(limit, now) } } : this.unknown();
  }

  async op_receipts() {
    const limit = await this.storage.get("limit");
    return limit ? { status: 200, body: { ok: true, code: limit.code, receipts: await this.storage.get("receipts") } } : this.unknown();
  }

  /** Which wallet signed this limit. Used inside Revoka ID only, never sent to a caller. */
  async op_owner() {
    const limit = await this.storage.get("limit");
    return limit ? { status: 200, body: { jkt: limit.jkt } } : this.unknown();
  }

  op_check(args, now) {
    return this.decide(args, now, false);
  }

  op_spend(args, now) {
    return this.decide(args, now, true);
  }

  /** A purchase that was counted did not happen. Only its buyer has the key that spend() gave out. */
  async op_release({ ref, releaseKey, site }, now) {
    const limit = await this.storage.get("limit");
    if (!limit) return this.unknown();
    if (!releaseKey || !Object.hasOwn(limit.purchases, ref) || limit.releaseKeys[ref] !== releaseKey) {
      return problem(403, "No purchase under this limit has this ref and releaseKey.");
    }
    if (limit.releases >= MAX_RELEASES) return problem(409, "This limit has taken back as many purchases as it can.");
    const cents = limit.purchases[ref];
    limit.spentCents -= cents;
    limit.releases += 1;
    delete limit.purchases[ref];
    delete limit.releaseKeys[ref];
    await this.storage.put("limit", limit);
    await this.log(limit, "undo.done", "worker", { total: units(cents), currency: limit.currency, site: siteOrigin(site) }, now);
    return { status: 200, body: { ok: true, released: true, ...this.summary(limit, now) } };
  }

  unknown() {
    return problem(404, "No Revoka limit has this code. Ask the visitor to set one.");
  }

  summary(limit, now) {
    return {
      code: limit.code,
      currency: limit.currency,
      maxTotal: units(limit.maxCents),
      spent: units(limit.spentCents),
      left: units(limit.maxCents - limit.spentCents),
      maxPurchases: limit.maxPurchases,
      purchasesLeft: limit.maxPurchases - Object.keys(limit.purchases).length,
      expiresAt: new Date(limit.exp * 1000).toISOString(),
      expired: now >= limit.exp * 1000,
      askedBy: limit.askedBy,
    };
  }

  async decide({ total, currency, ref, site, frozen }, now, spend) {
    const limit = await this.storage.get("limit");
    if (!limit) return this.unknown();
    const cents = toCents(total);
    if (cents === null) return problem(400, "total must be a number with at most two decimals, such as 31.50.");
    const before = spend && Object.hasOwn(limit.purchases, ref) ? limit.purchases[ref] : undefined;
    if (before !== undefined && before === cents && currency === limit.currency) {
      // The same purchase sent again, such as after a lost answer. It counts once.
      return { status: 200, body: { ok: true, verdict: "ALLOW", reasons: [], counted: true, repeated: true, ...this.summary(limit, now) } };
    }
    const state = this.summary(limit, now);
    const reasons = [];
    if (frozen) reasons.push("The visitor froze their Revoka wallet, so nothing may be bought.");
    if (state.expired) reasons.push("This limit has expired. The visitor must sign a new one.");
    if (before !== undefined) reasons.push("This purchase reference was already used for another amount.");
    if (currency !== limit.currency) reasons.push(`The limit is in ${limit.currency}, not ${currency}.`);
    else if (cents > limit.maxCents - limit.spentCents) reasons.push(`${total.toFixed(2)} ${currency} is more than the ${state.left.toFixed(2)} ${currency} left of this limit.`);
    if (state.purchasesLeft < 1) reasons.push("Every purchase this limit allows was already made.");
    const allowed = reasons.length === 0;
    let releaseKey;
    if (allowed && spend) {
      releaseKey = crypto.randomUUID();
      limit.releaseKeys[ref] = releaseKey;
      limit.spentCents += cents;
      limit.purchases[ref] = cents;
      await this.storage.put("limit", limit);
    }
    const event = !allowed ? "check.failed" : spend ? "action.done" : "check.passed";
    await this.log(limit, event, "worker", { total, currency, site: siteOrigin(site), ...(allowed ? {} : { reason: reasons.join(" ") }) }, now);
    return { status: 200, body: { ok: true, verdict: allowed ? "ALLOW" : "BLOCK", reasons, counted: allowed && spend, ...(releaseKey ? { releaseKey } : {}), ...this.summary(limit, now) } };
  }

  async log(limit, event, actor, data, now) {
    const chain = (await this.storage.get("receipts")) || [];
    // Purchases and releases are always logged: their own caps bound them. Checks stop at the cap.
    if (chain.length >= MAX_RECEIPTS && !["action.done", "undo.done"].includes(event)) return;
    const key = await signingKey(this.env);
    const clean = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
    await this.storage.put("receipts", await appendReceipt(chain, { event, actor, ref: limit.code, data: clean, at: Math.floor(now / 1000) }, key.privateKey, key.kid));
  }
}

/** Ask the ledger named `name`. :return: { status, body } */
export async function askLedger(env, name, op, args, now) {
  const stub = env.LIMITS.get(env.LIMITS.idFromName(name));
  const res = await stub.fetch("https://ledger/", { method: "POST", body: JSON.stringify({ op, now, ...args }) });
  return { status: res.status, body: await res.json() };
}

/** Check a visitor-signed spending Lock. :return: the limit to store, or throws the reason. */
async function readLimit(lock, issuer, now) {
  const header = decodeProtectedHeader(lock);
  const jkt = header.jwk ? await calculateJwkThumbprint(header.jwk) : null;
  if (!jkt || header.kid !== jkt) throw new Error("The Lock does not carry the key that signed it.");
  const key = await importJWK({ ...header.jwk, alg: "EdDSA" }, "EdDSA");
  const payload = await verifyLock(lock, () => key, { expectedSite: issuer, seenJti: new Set(), now });
  if (payload.action !== "spend") throw new Error('The Lock\'s action must be "spend".');
  const maxCents = toCents(payload.limits?.maxPrice);
  const { maxQuantity, currency } = payload.limits || {};
  if (!maxCents) throw new Error("limits.maxPrice must be above 0, with at most two decimals.");
  if (!Number.isInteger(maxQuantity) || maxQuantity < 1 || maxQuantity > 20) throw new Error("limits.maxQuantity must be 1 to 20 purchases.");
  if (!/^[A-Z]{3}$/.test(currency || "")) throw new Error("limits.currency must be a 3-letter code.");
  return { code: await codeFor(lock), jkt, maxCents, currency, maxPurchases: maxQuantity, exp: payload.exp, askedBy: siteOrigin(payload.item?.askedBy) };
}

/**
 * Answer one /limits request. :return: { status, body }
 * frozenState(jkt) says whether a wallet is frozen. readJson() gives the request's body.
 */
export async function handleLimits(request, path, env, { issuer, now, frozenState, readJson }) {
  if (path === "/limits" && request.method === "POST") {
    const { lock } = await readJson();
    if (typeof lock !== "string") return problem(400, "Missing lock.");
    let limit;
    try {
      limit = await readLimit(lock, issuer, now);
    } catch (error) {
      return problem(400, `Revoka refused the limit: ${error.message}`);
    }
    if ((await frozenState(limit.jkt)).frozen) return problem(423, "This wallet is frozen. Unfreeze it on Revoka's page first.");
    return askLedger(env, `limit:${limit.code}`, "create", { limit }, now);
  }

  const [, , rawCode, op = "get", extra] = path.split("/");
  const code = String(rawCode || "").toUpperCase();
  if (!CODE.test(code) || extra !== undefined) return problem(404, "No Revoka limit has this code. Ask the visitor to set one.");
  const name = `limit:${code}`;
  if (request.method === "GET" && ["get", "receipts"].includes(op)) return askLedger(env, name, op, {}, now);
  if (request.method === "POST" && ["check", "spend"].includes(op)) {
    const { total, currency, ref, site } = await readJson();
    if (!/^[A-Z]{3}$/.test(currency || "")) return problem(400, "currency must be a 3-letter code, such as EUR.");
    if (op === "spend" && !/^[\w.-]{1,64}$/.test(ref || "")) return problem(400, "ref must be your own id for this purchase: 1 to 64 letters, digits, dots, dashes or underscores.");
    const owner = await askLedger(env, name, "owner", {}, now);
    if (owner.status !== 200) return owner;
    const { frozen } = await frozenState(owner.body.jkt);
    return askLedger(env, name, op, { total, currency, ref, site, frozen: !!frozen }, now);
  }
  if (request.method === "POST" && op === "release") {
    const { ref, releaseKey, site } = await readJson();
    return askLedger(env, name, op, { ref: String(ref), releaseKey, site }, now);
  }
  return problem(404, "Not found.");
}

// Revoka Receipts: an append-only, hash-chained, signed log of what happened.
// Spec: docs/spec-receipts.md  Schema: schemas/receipt.schema.json
//
// Each entry is { receipt, sig }:
//   receipt: { v, seq, prevHash, at, event, actor, ref?, data? }
//   sig:     a compact JWS (EdDSA) over the receipt's canonical JSON, by the actor's key
// prevHash is the SHA-256 (base64url) of the previous receipt's canonical JSON, or "GENESIS".
// Editing any receipt breaks its signature and the next receipt's prevHash; deleting or
// reordering one breaks seq and prevHash. verifyChain finds the first broken link.
import { CompactSign, compactVerify, decodeProtectedHeader } from "jose";

export const RECEIPT_VERSION = "revoka.receipt/0.1";
export const GENESIS = "GENESIS";
export const RECEIPT_EVENTS = [
  "lock.signed", "check.passed", "check.failed", "action.done",
  "bond.issued", "undo.requested", "undo.done", "freeze.on", "freeze.off",
];
export const RECEIPT_ACTORS = ["user", "agent", "site", "worker"];

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * Canonical JSON: object keys sorted, no spaces, undefined left out. The same data always
 * gives the same text, so the same hash. (A small subset of RFC 8785 JCS, enough for
 * receipts: strings, finite numbers, booleans, null, arrays and plain objects.)
 */
export function canonicalJson(value) {
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Receipts cannot hold NaN or Infinity.");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalJson(v === undefined ? null : v)).join(",")}]`;
  }
  if (typeof value === "object") {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(",")}}`;
  }
  throw new Error(`Receipts cannot hold a ${typeof value}.`);
}

function base64url(bytes) {
  let text = "";
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** SHA-256 of a receipt's canonical JSON, as base64url. */
export async function hashReceipt(receipt) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(canonicalJson(receipt)));
  return base64url(new Uint8Array(digest));
}

/**
 * Add one receipt to the end of a chain. Returns a NEW array; the old one is unchanged.
 * entry: { event, actor, ref?, data?, at? }  (at defaults to now, in seconds)
 */
export async function appendReceipt(chain, entry, privateKey, kid) {
  if (!kid) throw new Error("A kid is needed so readers know which key signed the receipt.");
  if (!RECEIPT_EVENTS.includes(entry?.event)) throw new Error(`Unknown receipt event "${entry?.event}".`);
  if (!RECEIPT_ACTORS.includes(entry?.actor)) throw new Error(`Unknown receipt actor "${entry?.actor}".`);
  const last = chain.length ? chain[chain.length - 1].receipt : null;
  const receipt = {
    v: RECEIPT_VERSION,
    seq: chain.length,
    prevHash: last ? await hashReceipt(last) : GENESIS,
    at: entry.at ?? Math.floor(Date.now() / 1000),
    event: entry.event,
    actor: entry.actor,
    ref: entry.ref,
    data: entry.data,
  };
  const sig = await new CompactSign(encoder.encode(canonicalJson(receipt)))
    .setProtectedHeader({ alg: "EdDSA", kid, typ: "revoka-receipt+jws" })
    .sign(privateKey);
  return [...chain, { receipt, sig }];
}

/**
 * Check a whole chain: order, links and every signature.
 * getPublicKey(kid, receipt) returns the key for that signer (throw for an unknown key).
 * Returns { ok: true, length, head } or { ok: false, brokenAt, reason }.
 */
export async function verifyChain(chain, getPublicKey) {
  let prevHash = GENESIS;
  for (let i = 0; i < chain.length; i++) {
    const { receipt, sig } = chain[i] || {};
    const fail = (reason) => ({ ok: false, brokenAt: i, reason: `Receipt #${i}: ${reason}` });
    if (!receipt || !sig) return fail("missing receipt or signature.");
    if (receipt.v !== RECEIPT_VERSION) return fail(`unknown version ${receipt.v}.`);
    if (receipt.seq !== i) return fail(`expected seq ${i}, found ${receipt.seq} (a receipt was removed or moved).`);
    if (receipt.prevHash !== prevHash) return fail("prevHash does not match the receipt before it (the chain was changed).");
    let header;
    try {
      header = decodeProtectedHeader(sig);
    } catch {
      return fail("signature is not readable.");
    }
    if (header.alg !== "EdDSA" || header.typ !== "revoka-receipt+jws") return fail("signature has the wrong type.");
    try {
      const key = await getPublicKey(header.kid, receipt);
      const { payload } = await compactVerify(sig, key, { algorithms: ["EdDSA"] });
      if (decoder.decode(payload) !== canonicalJson(receipt)) return fail("receipt text differs from what was signed (edited).");
    } catch (error) {
      return fail(`signature check failed (${error.message}).`);
    }
    prevHash = await hashReceipt(receipt);
  }
  return { ok: true, length: chain.length, head: prevHash };
}

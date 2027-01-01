// Revoka guard: keep a purchase inside the limit your visitor signed.
//
//   import { spend } from "https://<revoka site>/revoka-guard.js";
//
//   const answer = await spend({ code, total: 31, currency: "EUR", ref: "order-1001" });
//   if (!answer.allowed) return { ok: false, reason: answer.reason };
//   const order = await makeThePurchase();
//   if (!order.ok) await answer.release();   // it did not happen: the money goes back to the limit
//
// Call it in the code that makes the purchase, not in the agent's instructions: a tricked
// agent can skip an instruction, but it cannot skip your code. It fails closed: when
// Revoka cannot be reached, allowed is false.
//
// To get a signed date on a record of your own (only its fingerprint leaves the page):
//
//   const signed = await signRecord(JSON.stringify(record));   // keep the exact text
//   const same = await signFingerprint(sha256hex);            // when you already have its SHA-256
//   // { ok: true, at, stamp, checkAt }: it proves when the record existed, not that it is true
//
// ref is your own id for the purchase. Sending the same ref and total again counts once.
// Send no names or other personal details. No dependencies. MIT licence.

const local = typeof location !== "undefined" && /^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname);

/** The Revoka ID service that keeps the limits. */
export const REVOKA_ID = local ? "http://127.0.0.1:8790" : "https://revoka-id.revokaopenagent.workers.dev";

async function post(service, send, code, op, data) {
  const site = typeof location !== "undefined" ? location.origin : undefined;
  const res = await send(`${service}/limits/${code.toUpperCase()}/${op}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ site, ...data }),
  });
  return res.json();
}

async function ask(op, { code, service = REVOKA_ID, send = fetch, ...purchase }) {
  const no = (reason) => ({ allowed: false, reason });
  if (!/^RV(-[0-9A-Z]{4}){3}$/i.test(code || "")) return no("This is not a Revoka limit code. It looks like RV-7K2Q-M4XD-9TBA.");
  try {
    const body = await post(service, send, code, op, purchase);
    if (body.verdict === "ALLOW") {
      const answer = { allowed: true, left: body.left, currency: body.currency };
      if (op === "spend") answer.release = () => release(service, send, code, purchase.ref, body.releaseKey);
      return answer;
    }
    return no(body.reasons?.join(" ") || body.error || "Revoka gave no clear answer.");
  } catch {
    return no("Revoka cannot be reached, so nothing may be bought.");
  }
}

/** Give a counted purchase's money back. :return: true when the limit has it back */
async function release(service, send, code, ref, releaseKey) {
  try {
    return (await post(service, send, code, "release", { ref, releaseKey })).released === true;
  } catch {
    return false;
  }
}

/** Would this purchase fit? Spends nothing. :return: { allowed, left } or { allowed: false, reason } */
export const check = ({ code, total, currency, ...options }) => ask("check", { code, total, currency, ...options });

/** Record this purchase if it fits. Call it right before buying.
 * :return: as check(), and release(), which takes the purchase back when it did not happen. */
export const spend = ({ code, total, currency, ref, ...options }) => ask("spend", { code, total, currency, ref, ...options });

/**
 * Sign and date a SHA-256 fingerprint you already have (64 hex digits).
 * :return: { ok, fingerprint, at, stamp, checkAt } or { ok: false, reason }. When ok is false,
 * keep your own seal and show the record as not signed by Revoka.
 */
export async function signFingerprint(fingerprint, { service = REVOKA_ID, send = fetch } = {}) {
  try {
    const res = await send(`${service}/stamps`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fingerprint }) });
    const body = await res.json();
    if (!body.ok || body.fingerprint !== fingerprint.toLowerCase()) return { ok: false, reason: body.error || "Revoka gave no clear answer." };
    return { ok: true, fingerprint: body.fingerprint, at: body.at, stamp: body.stamp, checkAt: `${service}/stamps/${body.fingerprint}` };
  } catch {
    return { ok: false, reason: "Revoka cannot be reached, so the record was not signed." };
  }
}

/** Sign and date a record, a text or bytes, which never leaves the page. Same return as signFingerprint(). */
export async function signRecord(record, options) {
  const bytes = typeof record === "string" ? new TextEncoder().encode(record) : record;
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return signFingerprint(Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join(""), options);
}

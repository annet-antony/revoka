// Revoka guard: keep a purchase inside the limit your visitor signed.
//
//   import { spend } from "https://<revoka site>/revoka-guard.js";
//
//   const answer = await spend({ code, total: 31, currency: "EUR", ref: "order-1001" });
//   if (!answer.allowed) return { ok: false, reason: answer.reason };
//   // ...make the purchase
//
// Call it in the code that makes the purchase, not in the agent's instructions: a tricked
// agent can skip an instruction, but it cannot skip your code. It fails closed: when
// Revoka cannot be reached, allowed is false.
//
// ref is your own id for the purchase. Sending the same ref and total again counts once.
// Send no names or other personal details. No dependencies. MIT licence.

const local = typeof location !== "undefined" && /^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname);

/** The Revoka ID service that keeps the limits. */
export const REVOKA_ID = local ? "http://127.0.0.1:8790" : "https://revoka-id.revokaopenagent.workers.dev";

async function ask(op, { code, service = REVOKA_ID, send = fetch, ...purchase }) {
  const no = (reason) => ({ allowed: false, reason });
  if (!/^RV(-[0-9A-Z]{4}){3}$/i.test(code || "")) return no("This is not a Revoka limit code. It looks like RV-7K2Q-M4XD-9TBA.");
  try {
    const site = typeof location !== "undefined" ? location.origin : undefined;
    const res = await send(`${service}/limits/${code.toUpperCase()}/${op}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ site, ...purchase }),
    });
    const body = await res.json();
    if (body.verdict === "ALLOW") return { allowed: true, left: body.left, currency: body.currency };
    return no(body.reasons?.join(" ") || body.error || "Revoka gave no clear answer.");
  } catch {
    return no("Revoka cannot be reached, so nothing may be bought.");
  }
}

/** Would this purchase fit? Spends nothing. :return: { allowed, left } or { allowed: false, reason } */
export const check = ({ code, total, currency, ...options }) => ask("check", { code, total, currency, ...options });

/** Record this purchase if it fits. Call it right before buying. Same return as check(). */
export const spend = ({ code, total, currency, ref, ...options }) => ask("spend", { code, total, currency, ref, ...options });

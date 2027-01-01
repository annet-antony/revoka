// Revoka Lock: a user-confirmed intent, signed as a JWT with EdDSA (Ed25519).
// Spec: docs/spec-lock.md  Schema: schemas/intent.schema.json
import { SignJWT, jwtVerify, decodeProtectedHeader } from "jose";

export const LOCK_TYPE = "revoka-lock+jwt";
export const LOCK_VERSION = "revoka.intent/0.1";
const MAX_LIFETIME_SECONDS = 15 * 60;
/** A shared limit ("spend") may last a day: it is counted, and Freeze stops it on every check. */
export const MAX_SPEND_LIFETIME_SECONDS = 24 * 3600;
const maxLifetime = (action) => (action === "spend" ? MAX_SPEND_LIFETIME_SECONDS : MAX_LIFETIME_SECONDS);

function checkIntent(intent) {
  const need = ["jti", "iss", "sub", "aud", "action", "limits", "confirmed"];
  for (const key of need) {
    if (intent?.[key] === undefined) throw new Error(`Intent is missing "${key}".`);
  }
  if (intent.confirmed.by !== "user") throw new Error("Intent was not confirmed by the user.");
  const { maxPrice, currency, maxQuantity } = intent.limits;
  if (typeof maxPrice !== "number" || maxPrice < 0) throw new Error("limits.maxPrice must be a number >= 0.");
  if (!/^[A-Z]{3}$/.test(currency ?? "")) throw new Error("limits.currency must be a 3-letter code like EUR.");
  if (!Number.isInteger(maxQuantity) || maxQuantity < 1) throw new Error("limits.maxQuantity must be a whole number >= 1.");
}

/**
 * Sign a confirmed intent. Returns the Lock as a compact string "header.payload.signature".
 * lifetimeSeconds: how long the Lock is valid (default 10 minutes, at most 15; a day for "spend").
 * jwk: optional public JWK of the signer, put in the header (needed for Revoka Check).
 */
export async function signLock(intent, privateKey, kid, { lifetimeSeconds = 600, now = Date.now(), jwk } = {}) {
  checkIntent(intent);
  if (!kid) throw new Error("A kid is needed so sites know which key to check.");
  const life = Math.min(lifetimeSeconds, maxLifetime(intent.action));
  const iat = Math.floor(now / 1000);
  const { iss, sub, aud, jti, ...rest } = intent;
  return new SignJWT({ ...rest, v: LOCK_VERSION })
    // jwk: the signer's public key, so a site that has never seen this wallet can check
    // the signature. Revoka Check then ties that key to a trusted issuer (check.js).
    .setProtectedHeader({ alg: "EdDSA", kid, typ: LOCK_TYPE, ...(jwk ? { jwk } : {}) })
    .setIssuer(iss)
    .setSubject(sub)
    .setAudience(aud)
    .setJti(jti)
    .setIssuedAt(iat)
    .setExpirationTime(iat + life)
    .sign(privateKey);
}

/**
 * Verify a Lock as a receiving site. Throws a clear Error, or returns the payload.
 * getPublicKey(kid, iss) returns the signer's public key (later: Revoka Check fetches it).
 * seenJti: a Set the site keeps, so the same Lock can't be used twice.
 */
export async function verifyLock(lock, getPublicKey, { expectedSite, seenJti, now = Date.now() } = {}) {
  if (!expectedSite) throw new Error("verifyLock needs expectedSite (this site's origin).");
  if (!seenJti) throw new Error("verifyLock needs seenJti, a Set of used Lock ids.");
  const { kid } = decodeProtectedHeader(lock);
  const { payload } = await jwtVerify(lock, (header, token) => getPublicKey(kid, token.payload?.iss), {
    algorithms: ["EdDSA"],
    typ: LOCK_TYPE,
    audience: expectedSite,
    currentDate: new Date(now),
    requiredClaims: ["iss", "sub", "jti", "iat", "exp"],
  });
  if (payload.v !== LOCK_VERSION) throw new Error(`Unknown Lock version ${payload.v}.`);
  if (payload.exp - payload.iat > maxLifetime(payload.action)) throw new Error("Lock lives too long.");
  if (payload.confirmed?.by !== "user") throw new Error("Lock was not confirmed by the user.");
  if (seenJti.has(payload.jti)) throw new Error("Lock was already used (replay).");
  seenJti.add(payload.jti);
  return payload;
}

/**
 * Check one concrete action against a verified Lock. Returns { ok: true } or { ok: false, reason }.
 * action: { type: "book", price, currency, quantity }
 */
export function withinLock(payload, action) {
  if (action.type !== payload.action) return { ok: false, reason: `The Lock allows "${payload.action}", not "${action.type}".` };
  if (action.currency !== payload.limits.currency) return { ok: false, reason: `The Lock is in ${payload.limits.currency}, not ${action.currency}.` };
  if (action.price > payload.limits.maxPrice) return { ok: false, reason: `Price ${action.price} is above the Lock's limit of ${payload.limits.maxPrice}.` };
  if (action.quantity > payload.limits.maxQuantity) return { ok: false, reason: `${action.quantity} is more than the Lock's limit of ${payload.limits.maxQuantity}.` };
  return { ok: true };
}

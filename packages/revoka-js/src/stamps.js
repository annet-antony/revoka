// Revoka Stamp: a signed date on someone else's record, made from its fingerprint alone.
// It proves that a record with this fingerprint existed by that time and has not changed
// since. It says nothing about whether the record is true, or who wrote it.
// Spec: docs/spec-stamps.md
import { SignJWT, jwtVerify } from "jose";

export const STAMP_TYPE = "revoka-stamp+jwt";
export const STAMP_VERSION = "revoka.stamp/0.1";

/** A SHA-256 fingerprint in one form: 64 lowercase hex digits. Null when it is not one. */
export function cleanFingerprint(value) {
  const hex = typeof value === "string" ? value.trim().toLowerCase().replace(/^sha-?256:/, "") : "";
  return /^[0-9a-f]{64}$/.test(hex) ? hex : null;
}

/** The SHA-256 fingerprint of a text or of bytes. */
export async function fingerprintOf(record) {
  const bytes = typeof record === "string" ? new TextEncoder().encode(record) : record;
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function signStamp({ fingerprint, issuer, now = Date.now() }, privateKey, kid) {
  const clean = cleanFingerprint(fingerprint);
  if (!clean) throw new Error("A stamp needs a SHA-256 fingerprint: 64 hex digits.");
  return new SignJWT({ v: STAMP_VERSION, fingerprint: clean })
    .setProtectedHeader({ alg: "EdDSA", typ: STAMP_TYPE, kid })
    .setIssuer(issuer)
    .setIssuedAt(Math.floor(now / 1000))
    .sign(privateKey);
}

/**
 * Check a stamp against the fingerprint of the record you hold.
 * getPublicKey(kid) returns the issuer's published key. Returns { fingerprint, at } or throws.
 */
export async function verifyStamp(stamp, fingerprint, getPublicKey, { issuer } = {}) {
  if (!issuer) throw new Error("verifyStamp needs issuer, the service you trust to date records.");
  const { payload } = await jwtVerify(stamp, (header) => getPublicKey(header.kid), {
    algorithms: ["EdDSA"], typ: STAMP_TYPE, issuer, requiredClaims: ["iat"],
  });
  if (payload.v !== STAMP_VERSION) throw new Error(`Unknown stamp version ${payload.v}.`);
  const clean = cleanFingerprint(fingerprint);
  if (!clean || payload.fingerprint !== clean) throw new Error("This stamp is for another record, or the record was changed.");
  return { fingerprint: clean, at: new Date(payload.iat * 1000).toISOString() };
}

// Revoka Check: a site that has never met this user or agent can still trust a Lock,
// because a trusted ISSUER (the agent's wallet service) vouches for it, and the issuer's
// public keys are fetched from its OFFICIAL domain: <issuer>/.well-known/revoka.json.
// Sites publish their own keys the same way, so anyone can check a Bond or a closure
// certificate against the site's official domain.
// Spec: docs/spec-check.md
import { CompactSign, compactVerify, decodeProtectedHeader, decodeJwt, importJWK, calculateJwkThumbprint } from "jose";
import { verifyLock } from "./lock.js";
import { canonicalJson } from "./receipts.js";

export const ATTEST_TYPE = "revoka-attest+jws";
export const ATTEST_VERSION = "revoka.attest/0.1";
export const ISSUER_VERSION = "revoka.issuer/0.1";
export const SITE_VERSION = "revoka.site/0.1";
export const WELL_KNOWN = "/.well-known/revoka.json";

const enc = new TextEncoder();
const dec = new TextDecoder();
const nowSeconds = () => Math.floor(Date.now() / 1000);

function b64url(bytes) {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** SHA-256 of a token, base64url: binds an attestation to one exact Lock. */
export async function lockHash(token) {
  return b64url(await crypto.subtle.digest("SHA-256", enc.encode(token)));
}

/** An origin we may fetch keys from: https, or http on this computer for local testing. */
export function checkOrigin(origin) {
  let url;
  try {
    url = new URL(origin);
  } catch {
    throw new Error(`"${origin}" is not a web address.`);
  }
  const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) throw new Error(`${origin} must use https.`);
  if (url.origin !== origin) throw new Error(`${origin} must be a bare origin, like https://example.com.`);
  return url.origin;
}

/**
 * Fetch an issuer's or a site's Revoka document from its official domain.
 * fetchJson(url) returns parsed JSON (inject it in tests). cache: an optional Map.
 * The document must name the same origin it was fetched from.
 */
export async function resolveKeys(origin, { fetchJson = defaultFetchJson, cache } = {}) {
  checkOrigin(origin);
  if (cache?.has(origin)) return cache.get(origin);
  const doc = await fetchJson(`${origin}${WELL_KNOWN}`);
  const named = doc?.issuer || doc?.site;
  if (named !== origin) throw new Error(`${origin}${WELL_KNOWN} names ${named || "no origin"}, not itself.`);
  if (![ISSUER_VERSION, SITE_VERSION].includes(doc.v)) throw new Error(`Unknown Revoka document version ${doc.v}.`);
  if (!Array.isArray(doc.keys?.keys) || !doc.keys.keys.length) throw new Error(`${origin} publishes no keys.`);
  cache?.set(origin, doc);
  return doc;
}

async function defaultFetchJson(url) {
  const res = await fetch(url, { redirect: "error", headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`${url} answered ${res.status}.`);
  return res.json();
}

/** The public key with this kid from a Revoka document. */
export async function keyFromDoc(doc, kid) {
  const jwk = doc.keys.keys.find((k) => k.kid === kid);
  if (!jwk) throw new Error(`${doc.issuer || doc.site} does not publish key ${kid}.`);
  return importJWK({ ...jwk, alg: "EdDSA" }, "EdDSA");
}

/** Read the signer's key from a Lock's header and check its kid is its thumbprint. */
async function lockSignerKey(lockToken) {
  const header = decodeProtectedHeader(lockToken);
  if (!header.jwk) throw new Error("The Lock carries no public key (jwk), so it cannot be checked.");
  const jkt = await calculateJwkThumbprint(header.jwk);
  if (header.kid !== jkt) throw new Error("The Lock's kid does not match its key.");
  return { jkt, key: await importJWK({ ...header.jwk, alg: "EdDSA" }, "EdDSA") };
}

/**
 * ISSUER side: vouch for a Lock the user's wallet signed. Checks the wallet's signature,
 * expiry and that the Lock is for an allowed site, then signs an attestation bound to the
 * exact Lock (its hash) and to the wallet key (cnf.jkt).
 * :return: { token, attestation }
 */
export async function attestLock(lockToken, { issuer, privateKey, kid, allowedAudiences, now = Date.now() }) {
  const { jkt, key } = await lockSignerKey(lockToken);
  const { aud } = decodeJwt(lockToken);
  const site = Array.isArray(aud) ? aud[0] : aud;
  if (allowedAudiences && !allowedAudiences.includes(site)) throw new Error(`This issuer does not vouch for Locks for ${site}.`);
  const payload = await verifyLock(lockToken, () => key, { expectedSite: site, seenJti: new Set(), now });
  const attestation = {
    v: ATTEST_VERSION,
    iss: issuer,
    aud: site,
    lockJti: payload.jti,
    lockHash: await lockHash(lockToken),
    sub: payload.sub,
    cnf: { jkt },
    iat: Math.floor(now / 1000),
    exp: payload.exp,
  };
  const token = await new CompactSign(enc.encode(canonicalJson(attestation)))
    .setProtectedHeader({ alg: "EdDSA", typ: ATTEST_TYPE, kid })
    .sign(privateKey);
  return { token, attestation };
}

/**
 * SITE side, Revoka Check: verify a Lock and its issuer attestation.
 * 1. The attestation's issuer is one this site trusts.
 * 2. The issuer's keys come from its official domain, and its signature is valid.
 * 3. The attestation names this exact Lock, this site and this wallet key.
 * 4. The Lock itself is valid (signature, site, expiry, user confirmation, not reused).
 * :return: { payload, jkt, issuer } or throws with the reason.
 */
export async function verifyAttestedLock(lockToken, attestationToken, { expectedSite, trustedIssuers, seenJti, fetchJson, cache, now = Date.now() }) {
  if (!attestationToken) throw new Error("Revoka Check failed: the Lock has no issuer attestation.");
  let claimed;
  try {
    claimed = JSON.parse(dec.decode(Uint8Array.from(atob(attestationToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))));
  } catch {
    throw new Error("Revoka Check failed: the attestation is not readable.");
  }
  if (!trustedIssuers?.includes(claimed.iss)) throw new Error(`Revoka Check failed: ${claimed.iss || "an unknown issuer"} is not a trusted Revoka issuer for this site.`);
  let doc;
  try {
    doc = await resolveKeys(claimed.iss, { fetchJson, cache });
  } catch (error) {
    throw new Error(`Revoka Check failed: could not read the issuer's keys from its official domain (${error.message})`);
  }
  let attestation;
  try {
    const { payload } = await compactVerify(attestationToken, async (header) => {
      if (header.alg !== "EdDSA" || header.typ !== ATTEST_TYPE) throw new Error("wrong attestation type");
      return keyFromDoc(doc, header.kid);
    });
    attestation = JSON.parse(dec.decode(payload));
  } catch (error) {
    throw new Error(`Revoka Check failed: the issuer's signature is not valid (${error.message}).`);
  }
  if (attestation.v !== ATTEST_VERSION || attestation.iss !== claimed.iss) throw new Error("Revoka Check failed: unknown attestation.");
  if (attestation.aud !== expectedSite) throw new Error(`Revoka Check failed: the attestation is for ${attestation.aud}.`);
  if (attestation.lockHash !== (await lockHash(lockToken))) throw new Error("Revoka Check failed: the attestation is for a different Lock.");
  const { jkt, key } = await lockSignerKey(lockToken);
  if (attestation.cnf?.jkt !== jkt) throw new Error("Revoka Check failed: the Lock was signed by a different wallet key.");
  if (attestation.exp * 1000 < now) throw new Error("Revoka Check failed: the attestation has expired.");
  const payload = await verifyLock(lockToken, () => key, { expectedSite, seenJti, now });
  if (payload.jti !== attestation.lockJti) throw new Error("Revoka Check failed: Lock id mismatch.");
  return { payload, jkt, issuer: attestation.iss };
}

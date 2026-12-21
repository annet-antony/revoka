// Revoka Freeze: one switch, held by the user, that makes every site refuse new agent
// actions made with that user's wallet key. The issuer stores the state; sites ask it
// before they act. Spec: docs/spec-freeze.md
import { CompactSign, compactVerify, decodeProtectedHeader, importJWK, calculateJwkThumbprint } from "jose";
import { canonicalJson } from "./receipts.js";

export const FREEZE_TYPE = "revoka-freeze+jws";
export const FREEZE_VERSION = "revoka.freeze/0.1";
const MAX_AGE_SECONDS = 120;
const enc = new TextEncoder();
const dec = new TextDecoder();

/** USER side: sign "freeze on/off" with the wallet key (only the key holder can do it). */
export async function signFreeze(frozen, privateKey, jwk, { now = Date.now() } = {}) {
  const kid = await calculateJwkThumbprint(jwk);
  return new CompactSign(enc.encode(canonicalJson({ v: FREEZE_VERSION, frozen: !!frozen, iat: Math.floor(now / 1000), t: now })))
    .setProtectedHeader({ alg: "EdDSA", typ: FREEZE_TYPE, kid, jwk })
    .sign(privateKey);
}

/** ISSUER side: check a freeze request. :return: { jkt, frozen } or throws. */
export async function verifyFreeze(token, { now = Date.now() } = {}) {
  const header = decodeProtectedHeader(token);
  if (header.typ !== FREEZE_TYPE || header.alg !== "EdDSA" || !header.jwk) throw new Error("Not a Revoka Freeze request.");
  const jkt = await calculateJwkThumbprint(header.jwk);
  if (header.kid !== jkt) throw new Error("The request's kid does not match its key.");
  const { payload } = await compactVerify(token, await importJWK({ ...header.jwk, alg: "EdDSA" }, "EdDSA"));
  const body = JSON.parse(dec.decode(payload));
  if (body.v !== FREEZE_VERSION) throw new Error("Unknown freeze version.");
  const age = Math.floor(now / 1000) - body.iat;
  if (age > MAX_AGE_SECONDS || age < -30) throw new Error("This freeze request is too old. Try again.");
  return { jkt, frozen: !!body.frozen, iat: body.iat, t: Number(body.t) || body.iat * 1000 };
}

/**
 * SITE side: is this wallet key frozen? Asks the issuer. Fails CLOSED: if the issuer
 * cannot be reached, the answer is "frozen", so an outage never lets an action through.
 */
export async function isFrozen(issuer, jkt, { fetchJson } = {}) {
  try {
    const get = fetchJson || (async (url) => {
      const res = await fetch(url, { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(String(res.status));
      return res.json();
    });
    const state = await get(`${issuer}/freeze/${encodeURIComponent(jkt)}`);
    return state?.frozen !== false;
  } catch {
    return true;
  }
}

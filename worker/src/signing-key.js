// Revoka ID's signing key, parsed once per isolate from the Worker secret.
import { importJWK } from "jose";

let cache = null;

/** :return: { kid, publicJwk, privateKey }. Throws "not-configured" without a usable key. */
export async function signingKey(env) {
  if (!env.REVOKA_SIGNING_JWK) throw new Error("not-configured");
  if (cache?.raw === env.REVOKA_SIGNING_JWK) return cache;
  const jwk = JSON.parse(env.REVOKA_SIGNING_JWK);
  if (!jwk.d || !jwk.kid) throw new Error("not-configured");
  const { d, ...pub } = jwk;
  cache = { raw: env.REVOKA_SIGNING_JWK, kid: jwk.kid, publicJwk: pub, privateKey: await importJWK({ ...jwk, alg: "EdDSA" }, "EdDSA") };
  return cache;
}

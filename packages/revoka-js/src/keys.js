// Key helpers (Ed25519 via jose / Web Crypto).
import { generateKeyPair, exportJWK, calculateJwkThumbprint } from "jose";

/** A new Ed25519 keypair. extractable: false keeps the private key inside Web Crypto. */
export async function generateKeys({ extractable = false } = {}) {
  return generateKeyPair("EdDSA", { crv: "Ed25519", extractable });
}

/** The public key as a JWK with kid (its RFC 7638 thumbprint), alg and use. */
export async function publicJwk(publicKey) {
  const { kty, crv, x } = await exportJWK(publicKey);
  const jwk = { kty, crv, x };
  return { ...jwk, kid: await calculateJwkThumbprint(jwk), alg: "EdDSA", use: "sig" };
}

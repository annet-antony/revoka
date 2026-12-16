// Revoka Lock: user-confirmed intent, signed as a compact JWS (alg EdDSA).
// Spec: docs/spec-lock.md  Schema: schemas/intent.schema.json

/** TODO: validate intent against schema, refuse if !intent.confirmed, then sign. Hint: jose `CompactSign`. */
export async function signLock(_intent, _privateKey, _kid) {
  throw new Error('TODO: signLock');
}

/**
 * TODO: verify signature, check aud === expectedSite, exp > now, jti not seen before.
 * Return the payload or throw a clear error.
 */
export async function verifyLock(_jws, _getPublicKey, _opts = { expectedSite: '', seenJti: new Set() }) {
  throw new Error('TODO: verifyLock');
}

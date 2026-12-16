// Key helpers (Ed25519 via jose / Web Crypto).

/** TODO: generate an Ed25519 keypair. Hint: jose `generateKeyPair('EdDSA', { crv: 'Ed25519', extractable: true })` */
export async function generateKeys() {
  throw new Error('TODO: generateKeys');
}

/** TODO: export public key as JWK with a `kid` (hint: jose `exportJWK` + `calculateJwkThumbprint`) */
export async function publicJwk(_publicKey) {
  throw new Error('TODO: publicJwk');
}

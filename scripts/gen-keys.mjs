// Day 1 task: generate a dev Ed25519 keypair into keys/ (git-ignored).
// Steps:
//   1. npm i jose -w @revoka/core   (or at root)
//   2. import { generateKeyPair, exportJWK, calculateJwkThumbprint } from 'jose'
//   3. generateKeyPair('EdDSA', { crv: 'Ed25519', extractable: true })
//   4. export both as JWK, set kid = thumbprint of the public JWK
//   5. write keys/dev.private.jwk.json and keys/dev.public.jwk.json
//   6. print the public JWK, NEVER print the private one
console.log('TODO: implement scripts/gen-keys.mjs (see comments)');

# Revoka Freeze: spec

Status: implemented (v0.1). Code: `packages/revoka-js/src/freeze.js`, issuer `worker/src/issuer.js`.

## Purpose

One switch, held only by the visitor, that stops every agent action made with their
wallet at once, including Locks they signed before.

## Flow

1. The visitor clicks **Freeze my agent**. The wallet signs a request
   (`typ: revoka-freeze+jws`, payload `{ v, frozen, iat, t }`) with its own key, and puts
   the public key in the header.
2. `POST {issuer}/freeze { token }`. The issuer checks the signature, that the request is
   under 2 minutes old, and that it is newer than the last one it recorded (so an old
   "unfreeze" cannot be replayed). It stores `freeze:<jkt>` in KV.
3. Every site asks `GET {issuer}/freeze/<jkt>` before an agent action. **It fails
   closed**: if the issuer cannot be reached, the answer is "frozen".
4. While frozen, the issuer also refuses new attestations (423).

Only the key holder can freeze or unfreeze: nobody else can sign for that key.

Tests: `packages/revoka-js/test/check.test.js`, `worker/test/issuer.test.mjs`,
`demo-sites/*/tests/`.

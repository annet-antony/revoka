# Revoka Check: spec

Status: implemented (v0.1). Code: `packages/revoka-js/src/check.js`, issuer `worker/src/issuer.js`.

## Purpose

A Revoka Lock proves the visitor signed some limits. Revoka Check answers the next
question: **should this site trust the key that signed it?** A site never takes a key
from the agent or the page. It trusts an *issuer* it chose (Revoka ID), and reads that
issuer's keys from the issuer's own official domain.

## Parties

| Who | Holds | Publishes |
|---|---|---|
| Wallet (visitor's browser) | an Ed25519 key, non-extractable | its public key inside each Lock (`jwk` header) |
| Issuer (Revoka ID) | the issuer signing key (Worker secret) | `GET /.well-known/revoka.json` |
| Site (RailCo, Lumenlake) | a list of trusted issuers | nothing extra |

## Flow

1. The visitor confirms limits. The wallet signs a Lock (`typ: revoka-lock+jwt`) with
   its key, and puts the public key in the header (`jwk`, `kid` = its RFC 7638 thumbprint).
2. The wallet sends the Lock to `POST {issuer}/lock/attest`. The issuer refuses when the
   wallet is frozen (423), the Lock is for a site it does not serve, or the Lock is not
   valid. Otherwise it signs an **attestation** (`typ: revoka-attest+jws`):

   ```json
   { "v": "revoka.attest/0.1", "iss": "<issuer origin>", "aud": "<site origin>",
     "lockJti": "...", "lockHash": "<sha-256 of the Lock>", "sub": "...",
     "cnf": { "jkt": "<wallet key thumbprint>" }, "iat": 0, "exp": 0 }
   ```
3. The agent asks the site to act, with the Lock id. The site runs Revoka Check:
   - the attestation's `iss` is in the site's trusted issuers;
   - the issuer's keys come from `{iss}/.well-known/revoka.json`, whose `issuer` must equal
     `iss`, over https (http only for localhost);
   - the attestation signature is valid with the published key named by its `kid`;
   - `aud` is this site, `lockHash` matches the Lock, `cnf.jkt` matches the key that
     signed the Lock, and it has not expired;
   - then the Lock itself passes every Lock rule (`docs/spec-lock.md`), including replay.
4. The site asks the issuer whether the wallet is frozen (`docs/spec-freeze.md`).
5. Only then does it check the action against the Lock's limits and act.

## What it stops

| Attack | Stopped by |
|---|---|
| A Lock with no attestation | "no issuer attestation" |
| A rogue issuer | not in the site's trusted list |
| A fake key claiming to be the issuer | keys come only from the issuer's domain |
| An attestation copied onto another Lock | `lockHash` |
| A Lock re-signed with another key | `cnf.jkt` |
| A Lock for another site | `aud` |

Tests: `packages/revoka-js/test/check.test.js`, `worker/test/issuer.test.mjs`,
`demo-sites/railco/tests/lock.test.mjs`.

## Limits of the demo

- The site's own checks run in the page, next to the agent runtime. A production site
  runs the same functions on its server before it commits a booking.
- Each site has its own wallet, because browsers keep each site's storage apart.

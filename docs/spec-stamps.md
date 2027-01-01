# Revoka Stamps: a signed date on any site's record

Many agent sites seal their own records with a hash. A hash made and kept by the same site
shows an edit only to someone who kept the old hash, and it has no date anyone else can
check. Revoka adds an outside signature and a date, and never sees the record.

**It proves** that a record with this fingerprint existed by that time, and that the record
you hold is the same one. **It does not prove** that the contents are true, or who wrote it.

## Use it

- **From an agent:** ask the `revoka` network "Sign record sha256:`<64 hex digits>`". It answers
  with the time and a public link to the signature.
- **From code:** `signFingerprint(hex)` when your site already seals with SHA-256, or `signRecord(text)`. Both are in
  `revoka-guard.js` and return `{ ok, fingerprint, at, stamp, checkAt }`. Prefer this: a model can miscopy a
  fingerprint. Keep the exact text, because one changed space gives another fingerprint.

If signing fails, keep your own seal and show the record as not signed by Revoka. Nothing needs to
stop, unlike `spend()`.

The fingerprint must be SHA-256. Shorter or non-cryptographic hashes are refused, because two
records can be made to share one.

## HTTP API (Revoka ID)

- `POST /stamps` `{ fingerprint }` returns `{ ok, fingerprint, at, stamp, first }`. The first stamp
  for a fingerprint stands, so `first: false` comes with the original date.
- `GET /stamps/:fingerprint` returns the same, or 404.

`stamp` is a JWT (`typ: revoka-stamp+jwt`, EdDSA) with `v`, `fingerprint`, `iss` and `iat`. Check it
with `verifyStamp` from `revoka-core` and the keys at `/.well-known/revoka.json`.

## Rules

- 30 requests a minute for each network address, shared with the other services.
- Revoka ID keeps a stamp for a year. A copy the site kept can be checked for as long as Revoka ID
  publishes that key.
- Anyone who has a fingerprint can see when it was signed. For a short or guessable record, add
  a random value to the record before making the fingerprint.

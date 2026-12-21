# Revoka Receipts: spec

Status: DRAFT 0.1 · Code: `packages/revoka-js/src/receipts.js` · Tests: `packages/revoka-js/test/receipts.test.js`

## Purpose
When an agent acts for you, you need a record of what happened that nobody can quietly rewrite
afterwards: not the agent, not the site, not you. Revoka Receipts are an **append-only log** where
every step is **signed by whoever did it** and **linked to the step before** by a hash. If anyone edits,
deletes or reorders a step, verification fails and says exactly where.

## Data format
Each entry is `{ receipt, sig }`.

`receipt` (see [`schemas/receipt.schema.json`](../schemas/receipt.schema.json)):

| Field | Meaning |
|---|---|
| `v` | `revoka.receipt/0.1` |
| `seq` | Position in the chain, from 0 |
| `prevHash` | SHA-256 (base64url) of the previous receipt's canonical JSON, or `GENESIS` |
| `at` | Time in seconds |
| `event` | `lock.signed`, `check.passed`, `check.failed`, `action.done`, `bond.issued`, `undo.requested`, `undo.done`, `freeze.on`, `freeze.off` |
| `actor` | `user`, `agent`, `site` or `worker` |
| `ref` | The Lock (`jti`) or Bond id it is about |
| `data` | Event details, e.g. booking code and total |

`sig`: a compact JWS (`alg: EdDSA`, `typ: revoka-receipt+jws`, `kid`) over the receipt's **canonical JSON**.

**Canonical JSON** = keys sorted, no spaces, `undefined` left out (a subset of RFC 8785 JCS), so the
same data always hashes to the same value.

## Rules for writing (`appendReceipt`)
1. `seq` = length of the chain; `prevHash` = hash of the last receipt (or `GENESIS`).
2. The **actor signs** its own receipt with its own key (user → wallet key, site → site key).
3. Writing returns a new chain; earlier receipts are never changed.

## Rules for checking (`verifyChain`), in order, for each receipt
1. `v` is known.
2. `seq` equals its position (catches removed or moved receipts).
3. `prevHash` equals the hash of the receipt before (catches edits to earlier receipts).
4. The signature is EdDSA, type `revoka-receipt+jws`, by a key the reader accepts **for that actor**
   (a "site" receipt signed with the user's key is refused).
5. The signed text equals the receipt's canonical JSON (catches edits to this receipt).

The result is `{ ok: true, length, head }` or `{ ok: false, brokenAt, reason }`.

## Demo implementation (Phase 2)
RailCo writes `lock.signed` (user), `check.failed` or `check.passed` and `action.done` (site).
The **Revoka Receipts** panel lists them and has **Verify receipts** and **Run tamper test** (edits a
copy's last total to €0.00 and shows that the check catches it; the real chain is untouched).

## Security notes and limits
- The `head` hash summarises the whole chain. Publishing it (e.g. to the Worker) later stops anyone
  from cutting receipts off the **end**, which a chain alone cannot detect.
- In this demo the chain lives in the browser tab; in Phase 2 the Worker keeps a copy.

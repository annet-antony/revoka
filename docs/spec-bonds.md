# Revoka Bonds: spec

Status: v0.1, implemented in `packages/revoka-js/src/bonds.js` and RailCo.

## Purpose
Revoka Lock stops an agent from doing what the user did not allow. But agents (and
people) still make mistakes inside their limits: the wrong day, a trip that got
cancelled. A **Revoka Bond** is the site's signed promise that an action can be undone,
how, on what terms and until when. The user, not the agent, holds the power to call it
in, and the site answers with a signed **closure certificate**, so both sides can later
prove what was promised and what happened.

## Data format
- Bond: [`schemas/bond.schema.json`](../schemas/bond.schema.json), sent as a compact JWS
  with header `{ "alg": "EdDSA", "typ": "revoka-bond+jws", "kid": <site key> }`.
- Closure certificate: [`schemas/closure-certificate.schema.json`](../schemas/closure-certificate.schema.json),
  JWS `typ: "revoka-closure+jws"`, signed by the same site key.
- The payload is canonical JSON (sorted keys), the same as Receipts.

Example Bond payload (RailCo):

```json
{
  "v": "revoka.bond/0.1",
  "bondId": "6f0c…",
  "site": "https://revoka-railco.revokaopenagent.workers.dev",
  "intentJti": "a1b2…",
  "action": { "type": "book", "ref": "RC-7KQ2", "summary": "RC101 Northport → Lakeside, 2027-01-08 07:10, 1 passenger(s), €29.00" },
  "undo": { "method": "cancel", "endpoint": "cancel_booking", "currency": "EUR", "refundCents": 2900,
            "freeUntil": 1799300000, "lateRefundCents": 1450, "requiresUserConfirmation": true },
  "validUntil": 1799386400,
  "issuedAt": 1797862780
}
```

## Protocol steps
1. The agent books inside a Revoka Lock. The site does the action.
2. The site signs a Bond for it (`issueBond`), links it to the Lock (`intentJti`), and
   writes a `bond.issued` receipt.
3. Later the user (directly, or by asking the agent) asks to undo, naming the `bondId`.
4. The site shows the user the booking and the refund and **waits for confirmation**
   (RailCo: the action is marked `irreversible`, so the runtime opens a dialog).
5. The site checks its own signature on the Bond (`verifyBond`), that it is for this site
   and still open, then undoes the action. Receipts: `undo.requested` (user),
   `undo.done` (site).
6. The site signs a closure certificate (`closeBond`) with the outcome, the refund and the
   hash of the last receipt, tying it into the receipt chain.

## Verification rules (what a site MUST check before undoing)
- The JWS type is `revoka-bond+jws`, the algorithm EdDSA, the signature valid for the
  site's own key (a Bond signed by any other key is refused).
- `v` is `revoka.bond/0.1`, `site` is this site, `undo.requiresUserConfirmation` is true.
- Now ≤ `validUntil`. After that only an `expired` certificate may be issued.
- The Bond has not been closed before (one undo per Bond).
- The user confirmed this undo.

## Failure modes and what happens
| Problem | Result |
| --- | --- |
| Unknown `bondId` | Nothing is cancelled; the agent gets the reason |
| Refund or terms edited in the Bond | Signature check fails; nothing is cancelled; `check.failed` receipt |
| Bond already closed | Refused: "already closed" |
| After `validUntil` (departure) | Refused; only an `expired` certificate |
| User clicks "Keep my booking" | Nothing runs |

## Security notes
- **Replay:** a Bond closes once; the closure is stored and checked.
- **Expiry:** `validUntil` is a hard limit; `closeBond` refuses `undone` after it.
- **Scope:** a Bond names its site; another site's Bond is refused.
- **Agent misuse:** an agent cannot undo on its own: undo is irreversible and needs the
  user's confirmation, and the agent is told never to cancel what the user did not ask for.
- **Key rotation (todo):** the demo site key lives in the browser tab. Publishing site keys
  at `/.well-known/revoka.json` (task 2.4) lets anyone verify Bonds and certificates later.

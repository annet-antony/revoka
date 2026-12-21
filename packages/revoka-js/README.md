# revoka-core

Safety building blocks for AI agents that act on websites. Runs in browsers, Node 20+
and Cloudflare Workers (only Web Crypto and [`jose`](https://github.com/panva/jose)).

| Piece | What it does | Main functions |
|---|---|---|
| **Lock** | The user signs the most an agent may do on one site (action, item, total price, quantity, minutes). | `signLock`, `verifyLock`, `withinLock` |
| **Check** | A site trusts a Lock only if an issuer it chose vouches for it, using the keys on the issuer's own domain. | `attestLock`, `verifyAttestedLock`, `resolveKeys` |
| **Bond** | The site signs a promise that the action can be undone, and on what terms; undoing returns a signed closure certificate. | `issueBond`, `verifyBond`, `closeBond`, `verifyClosure` |
| **Freeze** | One switch, held only by the user, that makes sites refuse every agent action from their wallet. Fails closed. | `signFreeze`, `verifyFreeze`, `isFrozen` |
| **Receipts** | A signed, hash-chained log; editing, removing or reordering any entry is detected. | `appendReceipt`, `verifyChain` |

```js
import { signLock, verifyAttestedLock, withinLock } from "revoka-core";

// Site side: refuse anything outside the user's own signed limits.
const { payload } = await verifyAttestedLock(lock, attestation, {
  expectedSite: "https://shop.example",
  trustedIssuers: ["https://revoka-id.revokaopenagent.workers.dev"],
  seenJti: usedLockIds,
});
const fit = withinLock(payload, { type: "book", price: 32, currency: "EUR", quantity: 1 });
if (!fit.ok) throw new Error(fit.reason); // e.g. a prompt-injected "book 4 seats"
```

Specs: [Lock](../../docs/spec-lock.md), [Check](../../docs/spec-check.md),
[Bonds](../../docs/spec-bonds.md), [Freeze](../../docs/spec-freeze.md),
[Receipts](../../docs/spec-receipts.md). For browsers, `revoka-core/browser` is one entry
that also re-exports the `jose` helpers a page needs.

MIT licence. Status: 0.x, a working demo for the Open Agentic Web Challenge, not audited.

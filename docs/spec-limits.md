# Shared spending limits: Revoka as an agent other sites call

A Lock covers one booking on one site. A **shared limit** is a Lock that any site can
check: "up to 40 USD and 2 purchases in the next 24 hours". The visitor signs it once in
Revoka's own window, gets a code such as `RV-7K2Q-M4XD-9TBA`, and every site that asks
Revoka counts against the same limit.

Site: `demo-sites/revoka`. Service: `worker/src/limits.js`, inside Revoka ID.

## Call it from another agent site

| Where | Add |
|---|---|
| `allowed_peers` in `agent-manifest.json` | `https://revoka.revokaopenagent.workers.dev` |
| `link_labels` in the `.hocon` | `"https://revoka.revokaopenagent.workers.dev/revoka": "Revoka"` |
| The agent's `tools` | `https://revoka.revokaopenagent.workers.dev/revoka` |
| The agent's instructions | When to ask, such as "Before buying, ask revoka: Check `<code>`: USD 31" |

Requests hold only amounts, a currency and a code. Revoka shares these limit actions with any site:

| Action | Effect | Result |
|---|---|---|
| `set_limit` | Opens Revoka's window; the visitor signs or declines | The code, or `ok: false` |
| `check_purchase` | Spends nothing | `verdict` ALLOW or BLOCK, `reasons`, `left` |
| `get_receipts` | Read only | The log and whether it is intact |
| `get_revoka_facts` | Read only | What Revoka does and what a site must add |

The agentic-web kit advises against sharing a write with `"*"`. `set_limit` does it on
purpose: it spends nothing, it can only restrict spending, and nothing exists until the
visitor signs in a top-level window that the caller cannot read or click.

It also shares `sign_record` and `check_record`, see [spec-stamps.md](spec-stamps.md).

## Make it binding

An agent's check is advice: a tricked agent can skip it. A site enforces the limit by calling
`spend()` from `revoka-guard.js` in the code that makes the purchase. It fails closed.
If the purchase then fails, `answer.release()` gives its money back.
RailCo and Lumenlake Hotel do this when a booking carries a `revokaCode`.

## What works for a site that knows nothing else about Revoka

| Protection | For any caller | Needs the site's code |
|---|---|---|
| Signed limit | Set and check | `spend()` to enforce it |
| Receipts | What Revoka was asked, signed and chained | They do not prove what the site did |
| Freeze | The visitor presses it on Revoka's page; every check then says BLOCK | The site must ask before buying |
| Undo | Nothing | The seller signs a [Bond](spec-bonds.md) |

## HTTP API (Revoka ID)

- `POST /limits` `{ lock }`: store a limit. The Lock has `action: "spend"`, `aud` = Revoka
  ID's origin, `limits` (`maxPrice` in total, `currency`, `maxQuantity` = purchases), and the
  wallet's public key in its header (`jwk`, `kid` = its thumbprint).
- `GET /limits/:code`
- `POST /limits/:code/check` `{ total, currency, site }`
- `POST /limits/:code/spend` `{ total, currency, ref, site }`: the same `ref` and total count once.
- `POST /limits/:code/release` `{ ref, releaseKey, site }`: take back a counted purchase that did
  not happen. Only the answer that counted it holds `releaseKey`.
- `GET /limits/:code/receipts`

## Rules

- The visitor chooses 15 minutes, 1 hour or 24 hours. Locks for one booking stay at 15 minutes at most.
- One Durable Object per limit answers one request at a time, so two sites cannot spend the same money.
- The code comes from the signed Lock, so sending the same Lock again never refills a limit.
- Anyone with the code can read its receipts and use the limit up, but cannot raise it. `site`
  is what the caller says it is, not proof.
- At most 20 purchases can be taken back. RailCo and the hotel do not do it when a visitor later
  cancels a booking, only when the booking itself fails.
- A limit's data is deleted after 30 days.

# Revoka

**A spending limit your AI agent can't raise.**

Revoka is an agentic website that other sites' agents can call before they buy. You sign a
limit in Revoka's own window, any site can check a purchase against it, and one Freeze button
blocks every limit you signed there. Built for the
[Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/).

| Live site | What it is |
|---|---|
| [Revoka](https://revoka.revokaopenagent.workers.dev/) | The agent and page that other sites call |
| [RailCo](https://revoka-railco.revokaopenagent.workers.dev/) | A made-up train company that uses Revoka |
| [Lumenlake Hotel](https://revoka-hotel.revokaopenagent.workers.dev/) | A made-up hotel that uses Revoka |

This is a demo. It has not been audited, and no real money moves.

## What it does

| Feature | What it does | Spec |
|---|---|---|
| Shared limit | One limit you sign, for 15 minutes, 1 hour or 24 hours, that any site can check | [spec-limits](docs/spec-limits.md) |
| Freeze | One switch that blocks every limit signed with that wallet | [spec-freeze](docs/spec-freeze.md) |
| Receipts | A signed log that shows where an entry was edited or removed | [spec-receipts](docs/spec-receipts.md) |
| Signed record | A signed date on any site's record, from its SHA-256 fingerprint alone | [spec-stamps](docs/spec-stamps.md) |
| Lock | Your signed limits for one booking on one site | [spec-lock](docs/spec-lock.md) |
| Check | How a site decides whether to trust the key that signed a Lock | [spec-check](docs/spec-check.md) |
| Bond | The seller's signed promise that a booking can be undone, and on what terms | [spec-bonds](docs/spec-bonds.md) |

## Add Revoka to your site

Let your agent call Revoka:

```text
// agent-manifest.json
"allowed_peers": ["https://revoka.revokaopenagent.workers.dev"]

// your network file
"link_labels": { "https://revoka.revokaopenagent.workers.dev/revoka": "Revoka" }
"tools": ["https://revoka.revokaopenagent.workers.dev/revoka"]

// your agent's instructions
- When the visitor sets a budget, ask revoka: "Set a limit: USD 40, 2 purchases, 24 hours".
- Before buying, ask revoka: "Check <code>: USD 31". If it says BLOCK, do not buy.
```

A tricked agent can ignore its instructions, so also put the check in the code that makes the
purchase. If Revoka can't be reached, the purchase is refused.

```js
import { spend } from "https://revoka.revokaopenagent.workers.dev/revoka-guard.js";

const answer = await spend({ code, total: 31, currency: "USD", ref: "order-1001" });
if (!answer.allowed) return { ok: false, reason: answer.reason };
// ...make the purchase. If it fails: await answer.release();
```

## What it does not do

- A limit or Freeze binds only if the site's own purchase code calls `spend()`.
- Undo works only where the seller offers it.
- A signed record proves when the record existed, not that it is true.
- In the demo shops, the checks run in the page. A real shop should run them on its server.

The [threat model](docs/threat-model.md) lists each threat, what stops it and its test.

## Run the tests

Needs Node 22 or newer.

```bash
npm install
npm test                  # unit tests
npm run test:attacks      # the attack suite
npm run validate:schemas  # checks schemas/examples against schemas/
```

To run or deploy the sites, see [docs/deploy.md](docs/deploy.md).

## Repo layout

```
demo-sites/revoka/      Revoka's own site and agent, and revoka-guard.js
demo-sites/railco/      made-up train booking site
demo-sites/demo-hotel/  made-up hotel site
worker/                 Revoka ID, the service behind limits, Freeze and signed records
packages/revoka-js/     revoka-core, the library for Locks, Bonds, Freeze and receipts
packages/revoka-mcp/    the same safety tools for any MCP client
schemas/                JSON Schemas and examples
tests/attacks/          the attack suite
docs/                   specs, architecture, threat model and deployment
```

`revoka-core` and `revoka-mcp` are not on npm yet, so use them from this repository.

Built with Web Crypto and [`jose`](https://github.com/panva/jose) (Ed25519 signatures),
Cloudflare Workers and the challenge's browser runtime.

## License

MIT, see [LICENSE](LICENSE). The browser runtime in each site's `public/runtime/` folder has its
own [licence](demo-sites/revoka/public/runtime/LICENSE.txt).

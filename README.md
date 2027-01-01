# Revoka

**AgentPass Shield + Undo Bonds for web agents.**
Built for the Open Web Agents challenge (deadline: 11 Jan 2027, 17:00 Rome).

When an AI agent acts on a website for you, Revoka makes sure that:

1. the site can prove *what you agreed to* (**Revoka Lock**),
2. the site can prove *the agent is who it says it is* (**Revoka Check**),
3. every action comes with a signed promise it can be undone (**Revoka Bonds**),
4. you can stop everything instantly (**Revoka Freeze**),
5. there is a tamper-evident record of what happened (**Revoka Receipts**).

> All brands in demos are made up (RailCo, Demo Hotel). Every booking and every
> undo requires explicit user confirmation.

## Features

| Feature | What it does | Spec |
|---|---|---|
| Revoka Lock | User-signed Intent Lock (Ed25519 JWS) that receiving sites verify before acting | [docs/spec-lock.md](docs/spec-lock.md) |
| Revoka Check | Site calls back to the agent's official domain / NANDA record to verify identity | [docs/spec-check.md](docs/spec-check.md) |
| Revoka Bonds | Per-site signed undo promise; closure certificate when the bond is settled | [docs/spec-bonds.md](docs/spec-bonds.md) |
| Revoka Freeze | One switch that revokes every live Lock and Bond | [docs/spec-freeze.md](docs/spec-freeze.md) |
| Revoka Receipts | Hash-chained, signed log of every step | [docs/spec-receipts.md](docs/spec-receipts.md) |
| Revoka Stamps | A signed date on any site's record, from its fingerprint alone | [docs/spec-stamps.md](docs/spec-stamps.md) |
| Shared limits | One signed limit that any site's agent can check by calling Revoka | [docs/spec-limits.md](docs/spec-limits.md) |

## Repo layout

```
docs/                 specs, threat model, challenge checklist, Day 1 guide
schemas/              JSON Schemas (intent, bond, receipt, closure certificate) + examples
packages/revoka-js/   core library: sign/verify locks, bonds, receipts (jose + Ajv)
packages/revoka-mcp/  MCP server exposing Revoka tools to agents
worker/               Cloudflare Worker: signing service, Freeze state, shared limits
policies/             Cedar policies (what an intent may allow)
demo-sites/revoka/    Revoka's own site: the agent other teams' agents call
demo-sites/railco/    made-up train booking site that verifies Revoka
demo-sites/demo-hotel made-up hotel site that verifies Revoka
tests/attacks/        Promptfoo attack tests (prompt injection, replay, scope creep)
scripts/              key generation, schema validation
```

## Quick start

```bash
npm install
npm run keys              # creates a local dev keypair in keys/ (git-ignored)
npm run validate:schemas  # checks schemas/examples against schemas/
npm test
```

## Stack

Web Crypto + `jose` (Ed25519 / EdDSA JWS) · Cedar (WASM) policies · Ajv JSON Schema ·
Cloudflare Workers · Promptfoo · gitleaks + Semgrep.

## Status

🚧 Scaffold. See [docs/day-1.md](docs/day-1.md) for where to start.

## License

MIT, see [LICENSE](LICENSE).

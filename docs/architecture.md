# Architecture

```
            ┌──────────────────────── visitor's browser ────────────────────────┐
            │                                                                    │
 Visitor ──▶│ Chat (agent runtime, default Claude or BYOK)                       │
  confirms  │   │ 1. agent asks for a Lock ─▶ dialog ─▶ Revoka wallet signs it     │
  in a      │   │                              (key: non-extractable, IndexedDB)  │
  dialog    │   │ 2. wallet sends the Lock ─────────────────────────────────────┐ │
            │   ▼                                                               │ │
            │ Site actions (RailCo / Lumenlake)                                 │ │
            │   3. Revoka Check: attestation + issuer keys from its domain ◀──┐ │ │
            │   4. Freeze check (fails closed) ◀───────────────────────────────┤ │ │
            │   5. limits fit? ─▶ book ─▶ signed Bond ─▶ receipts (hash chain) │ │ │
            └──────────────────────────────────────────────────────────────────┼─┼─┘
                                                                               │ │
                   Revoka ID Worker (revoka-id.revokaopenagent.workers.dev)    │ │
                   /.well-known/revoka.json  ─────────────────────────────────┘ │
                   /lock/attest  ◀───────────────────────────────────────────────┘
                   /freeze, /freeze/:jkt (KV)
```

The two sites are also linked as partners: each assistant may ask the other site's
network (read-only, after a consent card) what it offers. Every booking happens on the
site's own page, under a Lock for that site.

Revoka itself is a third site that any agent may call (see [spec-limits.md](spec-limits.md)):

```
Any site's agent ─ "Set a limit: EUR 40, 2 purchases" ─▶ Revoka's agent ─▶ Revoka's window: the visitor signs
                 ◀─ RV-7K2Q-M4XD-9TBA ──────────────────
Any site's code  ─ spend(code, 31 EUR) ─▶ Revoka ID /limits (one Durable Object per limit) ─▶ ALLOW or BLOCK
```

## Components

| Path | What it is |
|---|---|
| `packages/revoka-js` (`revoka-core`) | The library: Lock, Check, Bonds, Freeze, Receipts. Web Crypto + `jose` only, so it runs in browsers, Node and Workers. |
| `packages/revoka-mcp` (`revoka-mcp`) | MCP server: the same safety tools for any agent; authority only after MCP elicitation (the user confirms in their client). |
| `worker/` | Revoka ID: the issuer. Publishes its keys, attests Locks, stores Freeze state and the shared limits. Also `llm-proxy.js`, the site-paid Claude proxy each site deploys. |
| `demo-sites/revoka` | Revoka's own site and agent: shared limits, checks, receipts, Freeze, and `revoka-guard.js` for other sites' code. |
| `demo-sites/railco`, `demo-sites/demo-hotel` | Two fictional agentic sites (agent-manifest, Neuro SAN network, browser runtime) that enforce everything. |

## Decisions

- **Where the user's key lives:** in the browser, created non-extractable and kept in
  the site's IndexedDB. The issuer never holds it, so it cannot sign for the user.
  Browsers keep each site's storage apart, so each site has its own wallet; a shared
  wallet (passkeys or a wallet app) is future work.
- **When sites check Freeze:** before every agent action, and they fail closed. Locks
  live 15 minutes at most (a shared limit up to 24 hours, with Freeze asked every time), so a Freeze also stops Locks signed before it.
- **Shared limits use Revoka's own wallet:** the signing window is on Revoka's site, so one
  key signs them whichever site asks, and one Freeze there stops them all. The wallets on
  RailCo and Lumenlake stay separate.
- **Freeze and limits live in Durable Objects,** because KV can answer with an old value for
  up to a minute.
- **Demo limit:** the site's checks run in the page next to the runtime (the challenge
  runs agents in the browser). A production site runs the same `revoka-core` functions on
  its server before it commits an order.

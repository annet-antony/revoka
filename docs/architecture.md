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

## Components

| Path | What it is |
|---|---|
| `packages/revoka-js` (`revoka-core`) | The library: Lock, Check, Bonds, Freeze, Receipts. Web Crypto + `jose` only, so it runs in browsers, Node and Workers. |
| `packages/revoka-mcp` (`revoka-mcp`) | MCP server: the same safety tools for any agent; authority only after MCP elicitation (the user confirms in their client). |
| `worker/` | Revoka ID: the issuer. Publishes its keys, attests Locks, stores Freeze state in KV. Also `llm-proxy.js`, the site-paid Claude proxy each site deploys. |
| `demo-sites/railco`, `demo-sites/demo-hotel` | Two fictional agentic sites (agent-manifest, Neuro SAN network, browser runtime) that enforce everything. |

## Decisions

- **Where the user's key lives:** in the browser, created non-extractable and kept in
  the site's IndexedDB. The issuer never holds it, so it cannot sign for the user.
  Browsers keep each site's storage apart, so each site has its own wallet; a shared
  wallet (passkeys or a wallet app) is future work.
- **When sites check Freeze:** before every agent action, and they fail closed. Locks
  live 15 minutes at most, so a Freeze also stops Locks signed before it.
- **Demo limit:** the site's checks run in the page next to the runtime (the challenge
  runs agents in the browser). A production site runs the same `revoka-core` functions on
  its server before it commits an order.

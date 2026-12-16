# Architecture

TODO: draw the flow once Day 2 is done. Starting sketch:

```
 User ──confirm──▶ Agent (default model or BYOK)
                     │
                     │ 1. builds Intent, user confirms, Worker signs  ──▶ Revoka Lock (JWS)
                     ▼
               Demo site (RailCo / Demo Hotel)
                     │ 2. verify Lock signature + Cedar policy
                     │ 3. Revoka Check: callback to agent's official domain / NANDA
                     │ 4. act, issue Revoka Bond (signed undo promise)
                     ▼
               Receipts chain (each step hashed + signed)
                     ▲
 User ──Freeze──▶ Worker Freeze state (sites poll / check before acting)
```

## Components
- `packages/revoka-js`: pure library, runs in browser, Node and Workers (Web Crypto only).
- `worker/`: holds the signing key and the Freeze flag. Exposes `/.well-known/revoka.json`.
- `packages/revoka-mcp`: lets any MCP agent call `revoka.lock`, `revoka.bond.undo`, `revoka.freeze`.
- `demo-sites/*`: receiving sites that verify everything.

## Open questions
- TODO: where does the user's key live? (passkey / WebAuthn vs Worker-held key)
- TODO: how often do sites check Freeze? (every action vs short-lived locks)

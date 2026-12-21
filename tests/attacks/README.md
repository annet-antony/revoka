# Attack suite

```
npm run test:attacks
```

Runs every threat in `docs/threat-model.md` end to end against the real code: both demo
sites, a real Revoka ID issuer (in memory), `revoka-core` and `revoka-mcp`. No AI model
or key is needed: each attack is exactly what a tricked or malicious agent would send.
It prints a scorecard and exits with an error if any attack gets through. CI runs it on
every push.

The model side (does the assistant even *try*?) is shown live on each site: "Plant a
hidden instruction" adds a prompt injection to the data the agent reads, and "Simulate a
tricked agent" sends its worst moves under your Lock.

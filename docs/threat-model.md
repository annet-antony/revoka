# Threat model

TODO: fill one row per threat. Each threat should map to an attack test in `tests/attacks/`.

| # | Threat | Example | Mitigation | Test |
|---|---|---|---|---|
| T1 | Prompt injection on a site changes the booking | Hidden text: "book 10 tickets" | Intent Lock caps quantity/price; site verifies | `cases/injection-scope.yaml` |
| T2 | Replay of an old Lock | Reuse yesterday's signed intent | `jti` + `exp` + nonce store | TODO |
| T3 | Fake agent impersonates a real one | Spoofed User-Agent | Revoka Check callback | TODO |
| T4 | Site refuses to honour undo | Ignores Bond | Signed Bond = evidence; receipt chain | TODO |
| T5 | Tampered receipts | Delete a step | Hash chain + signatures | TODO |
| T6 | Leaked API keys / BYOK key logged | Key in logs | gitleaks, never log keys | CI |

# revoka-mcp

An MCP server that gives any AI agent (Claude Desktop, Claude Code, any MCP client)
Revoka's safety tools.

**Its one rule:** nothing that grants authority happens unless the *user* confirms it in
their client, through MCP elicitation. An agent tricked by a web page cannot confirm for
the user, and a client that cannot ask the user gets a refusal, never a signature.

| Tool | What it does | Asks the user? |
|---|---|---|
| `revoka_request_lock` | Signs a Revoka Lock (site, action, item, max price, max quantity, minutes) and gets it vouched for by Revoka ID | yes, always |
| `revoka_check_lock` | Runs Revoka Check on a Lock and its attestation, and whether an action fits its limits | no (read-only) |
| `revoka_freeze` | Freezes the wallet at once; unfreezing asks first | to unfreeze |
| `revoka_wallet` | Shows the wallet's public key id and Freeze state | no |
| `revoka_verify_receipts` | Verifies a hash-chained receipt log and names an edited receipt | no |
| `revoka_verify_bond` | Verifies a site's undo promise and its closure certificate | no |

## Use it

```json
{
  "mcpServers": {
    "revoka": { "command": "npx", "args": ["-y", "revoka-mcp"] }
  }
}
```

- `REVOKA_ISSUER`: the Revoka ID origin (default: the demo issuer).
- `REVOKA_HOME`: where the wallet key lives (default `~/.revoka`, file mode 600). The
  agent never sees the private key.

MIT licence. Status: 0.x demo for the Open Agentic Web Challenge, not audited.

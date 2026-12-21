#!/usr/bin/env node
// revoka-mcp: Revoka's safety tools for any MCP client (stdio).
//   REVOKA_ISSUER  the Revoka ID origin (default: the demo issuer)
//   REVOKA_HOME    where the wallet key file lives (default: ~/.revoka)
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createRevokaServer, DEFAULT_ISSUER } from "./tools.js";
import { loadWallet } from "./wallet.js";

const wallet = await loadWallet();
const server = createRevokaServer({ wallet, issuer: process.env.REVOKA_ISSUER || DEFAULT_ISSUER });
await server.connect(new StdioServerTransport());
console.error(`revoka-mcp ready. Wallet ${wallet.kid}.`);

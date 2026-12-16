#!/usr/bin/env node
// MCP server that exposes Revoka to any agent.
// TODO (later week): npm i @modelcontextprotocol/sdk zod -w @revoka/mcp
//
// Planned tools:
//   revoka_propose_intent  -> returns an intent for the USER to confirm (never auto-confirms)
//   revoka_sign_lock       -> only after user confirmation; asks the Worker to sign
//   revoka_list_bonds      -> show live undo promises
//   revoka_undo            -> requires user confirmation, calls the bond's undo endpoint
//   revoka_freeze          -> stop everything
//   revoka_receipts        -> return the receipt chain
console.error('revoka-mcp: TODO, not implemented yet');

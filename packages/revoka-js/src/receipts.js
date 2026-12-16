// Revoka Receipts: append-only, hash-chained, signed log.
// Spec: docs/spec-receipts.md  Schema: schemas/receipt.schema.json

/** TODO: SHA-256 over canonical JSON (decide: RFC 8785 JCS). Use crypto.subtle.digest. */
export async function hashReceipt(_receipt) { throw new Error('TODO: hashReceipt'); }
/** TODO: set seq + prevHash from the last receipt, sign, return new chain. */
export async function appendReceipt(_chain, _receipt, _privateKey) { throw new Error('TODO: appendReceipt'); }
/** TODO: walk the chain, check every prevHash and signature. Return { ok, brokenAt }. */
export async function verifyChain(_chain, _getPublicKey) { throw new Error('TODO: verifyChain'); }

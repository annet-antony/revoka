import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPair } from "jose";
import { appendReceipt, verifyChain, hashReceipt, canonicalJson, GENESIS } from "../src/receipts.js";

const user = await generateKeyPair("EdDSA", { crv: "Ed25519" });
const site = await generateKeyPair("EdDSA", { crv: "Ed25519" });
const keys = { "user-key": user.publicKey, "site-key": site.publicKey };
const getKey = (kid) => {
  if (!keys[kid]) throw new Error(`unknown key ${kid}`);
  return keys[kid];
};

async function threeReceipts() {
  let chain = [];
  chain = await appendReceipt(chain, { event: "lock.signed", actor: "user", ref: "lock-1", data: { maxQuantity: 1 } }, user.privateKey, "user-key");
  chain = await appendReceipt(chain, { event: "check.passed", actor: "site", ref: "lock-1" }, site.privateKey, "site-key");
  chain = await appendReceipt(chain, { event: "action.done", actor: "site", ref: "lock-1", data: { code: "RC-AB12", total: "€32.00" } }, site.privateKey, "site-key");
  return chain;
}

test("canonical JSON ignores key order", () => {
  assert.equal(canonicalJson({ b: 1, a: [true, null, "x"] }), canonicalJson({ a: [true, null, "x"], b: 1 }));
});

test("chain of 3 receipts verifies", async () => {
  const chain = await threeReceipts();
  assert.equal(chain[0].receipt.prevHash, GENESIS);
  assert.equal(chain[1].receipt.prevHash, await hashReceipt(chain[0].receipt));
  const result = await verifyChain(chain, getKey);
  assert.equal(result.ok, true, result.reason);
  assert.equal(result.length, 3);
});

test("appendReceipt does not change the old chain", async () => {
  const chain = await threeReceipts();
  const longer = await appendReceipt(chain, { event: "freeze.on", actor: "user" }, user.privateKey, "user-key");
  assert.equal(chain.length, 3);
  assert.equal(longer.length, 4);
});

test("editing a middle receipt breaks the chain", async () => {
  const chain = await threeReceipts();
  const edited = structuredClone(chain);
  edited[1].receipt.event = "check.failed";
  const result = await verifyChain(edited, getKey);
  assert.equal(result.ok, false);
  assert.equal(result.brokenAt, 1);
});

test("editing data in the last receipt is caught", async () => {
  const chain = await threeReceipts();
  const edited = structuredClone(chain);
  edited[2].receipt.data.total = "€0.00";
  const result = await verifyChain(edited, getKey);
  assert.equal(result.ok, false);
  assert.equal(result.brokenAt, 2);
  assert.match(result.reason, /edited/);
});

test("deleting a receipt breaks the chain", async () => {
  const chain = await threeReceipts();
  const result = await verifyChain([chain[0], chain[2]], getKey);
  assert.equal(result.ok, false);
  assert.equal(result.brokenAt, 1);
});

test("a receipt signed by an unknown key is refused", async () => {
  const stranger = await generateKeyPair("EdDSA", { crv: "Ed25519" });
  let chain = await threeReceipts();
  chain = await appendReceipt(chain, { event: "undo.done", actor: "site" }, stranger.privateKey, "stranger");
  const result = await verifyChain(chain, getKey);
  assert.equal(result.ok, false);
  assert.equal(result.brokenAt, 3);
});

test("re-signing an edited receipt with the wrong key is refused", async () => {
  const chain = await threeReceipts();
  // An attacker rewrites receipt #2 and signs it with the USER key, pretending to be the site.
  const forged = await appendReceipt(chain.slice(0, 2), { event: "action.done", actor: "site", data: { total: "€0.00" } }, user.privateKey, "site-key");
  const result = await verifyChain(forged, getKey);
  assert.equal(result.ok, false);
  assert.equal(result.brokenAt, 2);
});

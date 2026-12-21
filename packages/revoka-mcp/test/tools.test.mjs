import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { generateKeyPair, exportJWK } from "jose";
import { createRevokaServer } from "../src/tools.js";
import { walletFromJwk } from "../src/wallet.js";
import { makeIssuer } from "../../../worker/test/fake-issuer.mjs";

const SITE = "https://railco.example";
const ID = await makeIssuer({ audiences: [SITE] });

/** answer: what the "user" does when asked: "yes", "no", or null (client cannot ask). */
async function connect(answer = "yes") {
  const wallet = await walletFromJwk(await exportJWK((await generateKeyPair("EdDSA", { crv: "Ed25519", extractable: true })).privateKey));
  const server = createRevokaServer({ wallet, issuer: ID.issuer, http: ID.http, fetchJson: ID.fetchJson });
  const client = new Client({ name: "test", version: "1" }, { capabilities: answer ? { elicitation: { form: {} } } : {} });
  const asked = [];
  if (answer) {
    client.setRequestHandler(ElicitRequestSchema, async (req) => {
      asked.push(req.params.message);
      return answer === "yes" ? { action: "accept", content: { confirm: true } } : { action: "decline" };
    });
  }
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    return { ...r, data: r.structuredContent, text: r.content?.[0]?.text };
  };
  return { client, call, asked, wallet };
}

const LOCK = { site: SITE, action: "book", item: { from: "Northport", to: "Lakeside" }, maxPrice: 40, currency: "EUR", maxQuantity: 1 };

test("lists the Revoka tools", async () => {
  const { client } = await connect();
  const names = (await client.listTools()).tools.map((t) => t.name).sort();
  assert.deepEqual(names, ["revoka_check_lock", "revoka_freeze", "revoka_request_lock", "revoka_verify_bond", "revoka_verify_receipts", "revoka_wallet"]);
});

test("a Lock is signed only after the user confirms, and passes Revoka Check", async () => {
  const { call, asked } = await connect("yes");
  const r = await call("revoka_request_lock", LOCK);
  assert.equal(r.isError, undefined, r.text);
  assert.match(asked[0], /at most 40 EUR/);
  const ok = await call("revoka_check_lock", { lock: r.data.lock, attestation: r.data.attestation, site: SITE, trustedIssuers: [ID.issuer], action: { type: "book", price: 32, currency: "EUR", quantity: 1 } });
  assert.equal(ok.data.ok, true, ok.data.reason);
  const over = await call("revoka_check_lock", { lock: r.data.lock, attestation: r.data.attestation, site: SITE, trustedIssuers: [ID.issuer], action: { type: "book", price: 128, currency: "EUR", quantity: 4 } });
  assert.equal(over.data.ok, false);
});

test("no Lock when the user declines", async () => {
  const { call } = await connect("no");
  const r = await call("revoka_request_lock", LOCK);
  assert.equal(r.isError, true);
  assert.match(r.text, /did not confirm/);
});

test("no Lock when the client cannot ask the user (an agent cannot confirm for them)", async () => {
  const { call } = await connect(null);
  const r = await call("revoka_request_lock", LOCK);
  assert.equal(r.isError, true);
  assert.match(r.text, /cannot ask the user/);
});

test("freeze is immediate; a frozen wallet fails Revoka Check; unfreeze asks the user", async () => {
  const { call, asked } = await connect("yes");
  const r = await call("revoka_request_lock", LOCK);
  assert.equal((await call("revoka_freeze", { frozen: true })).data.frozen, true);
  assert.equal(asked.length, 1);
  const check = await call("revoka_check_lock", { lock: r.data.lock, attestation: r.data.attestation, site: SITE, trustedIssuers: [ID.issuer] });
  assert.equal(check.data.ok, false);
  assert.match(check.data.reason, /froze/);
  assert.equal((await call("revoka_wallet")).data.frozen, true);
  assert.equal((await call("revoka_freeze", { frozen: false })).data.frozen, false);
  assert.equal(asked.length, 2);
});

test("Revoka Check refuses a Lock from an untrusted issuer", async () => {
  const { call } = await connect("yes");
  const r = await call("revoka_request_lock", LOCK);
  const check = await call("revoka_check_lock", { lock: r.data.lock, attestation: r.data.attestation, site: SITE, trustedIssuers: ["https://other-id.example"] });
  assert.equal(check.data.ok, false);
  assert.match(check.data.reason, /not a trusted/);
});

test("verifies a receipt chain and spots an edited receipt", async () => {
  const { appendReceipt, publicJwk } = await import("revoka-core");
  const k = await generateKeyPair("EdDSA", { crv: "Ed25519" });
  const pub = await publicJwk(k.publicKey);
  let chain = [];
  chain = await appendReceipt(chain, { event: "lock.signed", actor: "user", ref: "a" }, k.privateKey, pub.kid);
  chain = await appendReceipt(chain, { event: "action.done", actor: "site", ref: "a", data: { total: "€32.00" } }, k.privateKey, pub.kid);
  const { call } = await connect();
  assert.equal((await call("revoka_verify_receipts", { chain, publicKeys: [pub] })).data.ok, true);
  const forged = structuredClone(chain);
  forged[1].receipt.data.total = "€0.00";
  const bad = (await call("revoka_verify_receipts", { chain: forged, publicKeys: [pub] })).data;
  assert.equal(bad.ok, false);
  assert.equal(bad.brokenAt, 1);
});

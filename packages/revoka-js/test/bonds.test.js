import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPair } from "jose";
import { issueBond, verifyBond, closeBond, verifyClosure } from "../src/bonds.js";

const SITE = "https://railco.example";
const site = await generateKeyPair("EdDSA", { crv: "Ed25519" });
const other = await generateKeyPair("EdDSA", { crv: "Ed25519" });
const siteKey = (kid) => { if (kid !== "site-1") throw new Error("unknown key"); return site.publicKey; };
const now = Math.floor(Date.now() / 1000);

const BOND = {
  bondId: "bond-1",
  site: SITE,
  intentJti: "lock-1",
  action: { type: "book", ref: "RC-ABCD", summary: "RC101 Northport → Lakeside" },
  undo: { method: "cancel", endpoint: "cancel_booking", refundCents: 2900, currency: "EUR" },
  validUntil: now + 3600,
};

test("a signed Bond verifies and is open until validUntil", async () => {
  const { token, bond } = await issueBond(BOND, site.privateKey, "site-1", { now });
  assert.equal(bond.undo.requiresUserConfirmation, true);
  const result = await verifyBond(token, siteKey, { expectedSite: SITE, now });
  assert.equal(result.ok, true);
  assert.equal(result.open, true);
  assert.equal(result.bond.action.ref, "RC-ABCD");
  const later = await verifyBond(token, siteKey, { now: now + 7200 });
  assert.equal(later.open, false);
});

test("a Bond with a changed refund is rejected", async () => {
  const { token } = await issueBond(BOND, site.privateKey, "site-1", { now });
  const [h, p, s] = token.split(".");
  const payload = JSON.parse(Buffer.from(p, "base64url"));
  payload.undo.refundCents = 999999;
  const forged = [h, Buffer.from(JSON.stringify(payload)).toString("base64url"), s].join(".");
  const result = await verifyBond(forged, siteKey);
  assert.equal(result.ok, false);
});

test("a Bond signed by someone else's key is rejected", async () => {
  const { token } = await issueBond(BOND, other.privateKey, "attacker", { now });
  const result = await verifyBond(token, siteKey);
  assert.equal(result.ok, false);
});

test("a Bond for another site is rejected", async () => {
  const { token } = await issueBond(BOND, site.privateKey, "site-1", { now });
  const result = await verifyBond(token, siteKey, { expectedSite: "https://hotel.example" });
  assert.equal(result.ok, false);
  assert.match(result.reason, /belongs to/);
});

test("a Lock or receipt cannot be passed off as a Bond (type check)", async () => {
  const { token } = await closeBond({ ...BOND }, { outcome: "kept" }, site.privateKey, "site-1", { now });
  const result = await verifyBond(token, siteKey);
  assert.equal(result.ok, false);
});

test("closing a Bond gives a certificate that matches it", async () => {
  const { bond } = await issueBond(BOND, site.privateKey, "site-1", { now });
  const { token, certificate } = await closeBond(bond, { outcome: "undone", refundCents: 2900, receiptHash: "abc" }, site.privateKey, "site-1", { now });
  assert.equal(certificate.outcome, "undone");
  assert.equal((await verifyClosure(token, siteKey, { bond })).ok, true);
  const wrong = await verifyClosure(token, siteKey, { bond: { ...bond, bondId: "bond-2" } });
  assert.equal(wrong.ok, false);
});

test("an expired Bond cannot be undone, only closed as expired", async () => {
  const { bond } = await issueBond(BOND, site.privateKey, "site-1", { now });
  await assert.rejects(closeBond(bond, { outcome: "undone" }, site.privateKey, "site-1", { now: now + 7200 }), /expired/);
  const { certificate } = await closeBond(bond, { outcome: "expired" }, site.privateKey, "site-1", { now: now + 7200 });
  assert.equal(certificate.outcome, "expired");
});

test("issueBond refuses a Bond without an undo or already expired", async () => {
  await assert.rejects(issueBond({ ...BOND, undo: undefined }, site.privateKey, "site-1"), /undo/);
  await assert.rejects(issueBond({ ...BOND, validUntil: now - 1 }, site.privateKey, "site-1", { now }), /future/);
});

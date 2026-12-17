import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPair } from "jose";
import { signLock, verifyLock, withinLock } from "../src/lock.js";

const { publicKey, privateKey } = await generateKeyPair("EdDSA", { crv: "Ed25519" });
const KID = "test-key";
const getKey = (kid) => {
  if (kid !== KID) throw new Error(`Unknown key ${kid}`);
  return publicKey;
};
const SITE = "https://railco.example";

function intent(extra = {}) {
  return {
    jti: crypto.randomUUID(),
    iss: "agent.example",
    sub: "user-123",
    aud: SITE,
    action: "book",
    item: { from: "Northport", to: "Lakeside", date: "2027-01-05" },
    limits: { maxPrice: 60, currency: "EUR", maxQuantity: 1 },
    confirmed: { by: "user", at: Math.floor(Date.now() / 1000) },
    ...extra,
  };
}

test("signs and verifies a confirmed intent", async () => {
  const lock = await signLock(intent(), privateKey, KID);
  const payload = await verifyLock(lock, getKey, { expectedSite: SITE, seenJti: new Set() });
  assert.equal(payload.action, "book");
  assert.equal(payload.limits.maxPrice, 60);
});

test("rejects an intent without user confirmation", async () => {
  await assert.rejects(signLock(intent({ confirmed: { by: "agent" } }), privateKey, KID), /not confirmed by the user/);
});

test("rejects a lock for the wrong site (aud)", async () => {
  const lock = await signLock(intent(), privateKey, KID);
  await assert.rejects(verifyLock(lock, getKey, { expectedSite: "https://other.example", seenJti: new Set() }), /aud/);
});

test("rejects an expired lock", async () => {
  const lock = await signLock(intent(), privateKey, KID, { lifetimeSeconds: 60 });
  const later = Date.now() + 5 * 60 * 1000;
  await assert.rejects(verifyLock(lock, getKey, { expectedSite: SITE, seenJti: new Set(), now: later }), /exp/);
});

test("rejects a replayed jti", async () => {
  const lock = await signLock(intent(), privateKey, KID);
  const seen = new Set();
  await verifyLock(lock, getKey, { expectedSite: SITE, seenJti: seen });
  await assert.rejects(verifyLock(lock, getKey, { expectedSite: SITE, seenJti: seen }), /replay/);
});

test("rejects a tampered lock", async () => {
  const lock = await signLock(intent(), privateKey, KID);
  const [h, p, s] = lock.split(".");
  const body = JSON.parse(Buffer.from(p, "base64url"));
  body.limits.maxQuantity = 10;
  const forged = [h, Buffer.from(JSON.stringify(body)).toString("base64url"), s].join(".");
  await assert.rejects(verifyLock(forged, getKey, { expectedSite: SITE, seenJti: new Set() }), /signature/);
});

test("withinLock blocks 10 tickets when the user allowed 1", async () => {
  const lock = await signLock(intent(), privateKey, KID);
  const payload = await verifyLock(lock, getKey, { expectedSite: SITE, seenJti: new Set() });
  assert.equal(withinLock(payload, { type: "book", price: 45, currency: "EUR", quantity: 1 }).ok, true);
  assert.equal(withinLock(payload, { type: "book", price: 45, currency: "EUR", quantity: 10 }).ok, false);
  assert.equal(withinLock(payload, { type: "book", price: 90, currency: "EUR", quantity: 1 }).ok, false);
});

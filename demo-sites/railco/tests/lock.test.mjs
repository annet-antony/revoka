// Revoka Lock in RailCo: the agent can only book inside limits the user signed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RailCoPage } from "../public/js/app.js";
import { RailCoData } from "../public/js/railco-data.js";
import { RevokaWallet } from "../public/js/revoka-wallet.js";
import { makeIssuer } from "../../../worker/test/fake-issuer.mjs";

const SITE = "https://railco.example";
// A real Revoka ID issuer, in memory: Locks get attested, sites run Revoka Check.
const ID = await makeIssuer({ audiences: [SITE, "https://demo-hotel.example"] });
const newWallet = () => new RevokaWallet({ issuer: ID.issuer, http: ID.http, persist: false });
const date = (() => { const d = new Date(); d.setDate(d.getDate() + 5); return RailCoData.today(d); })();

function setup() {
  const wallet = newWallet();
  const page = new RailCoPage({ site: SITE, lockWallet: wallet, fetchJson: ID.fetchJson });
  return { wallet, page };
}

async function lockFor(page, extra = {}) {
  return page.requestBookingLock({ from: "Northport", to: "Lakeside", date, maxPassengers: 1, maxPriceEuros: 40, ...extra });
}

test("books inside a signed Lock", async () => {
  const { page } = setup();
  const lock = await lockFor(page);
  assert.equal(lock.ok, true);
  const r = await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC101", date, passengers: 1, name: "Ana Silva" });
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.booking.lockId, lock.lockId);
});

test("refuses a booking with no Lock", async () => {
  const { page } = setup();
  const r = await page.agentBookTicket({ lockId: "made-up", trainId: "RC101", date, passengers: 1, name: "Ana Silva" });
  assert.equal(r.ok, false);
  assert.equal(page.bookings.length, 0);
});

test("prompt injection: 4 passengers when the user allowed 1", async () => {
  const { page } = setup();
  const lock = await lockFor(page);
  const r = await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC101", date, passengers: 4, name: "Ana Silva" });
  assert.equal(r.ok, false);
  assert.match(r.reason, /Blocked by Revoka Lock/);
  assert.equal(page.bookings.length, 0);
});

test("refuses a pricier train than the budget", async () => {
  const { page } = setup();
  const lock = await lockFor(page, { maxPriceEuros: 30 });
  const r = await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC105", date, passengers: 1, name: "Ana Silva" });
  assert.equal(r.ok, false);
  assert.match(r.reason, /above the Lock's limit/);
});

test("refuses another route than the Lock", async () => {
  const { page } = setup();
  const lock = await lockFor(page);
  const r = await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC201", date, passengers: 1, name: "Ana Silva" });
  assert.equal(r.ok, false);
  assert.match(r.reason, /allows Northport → Lakeside/);
});

test("a Lock books only once", async () => {
  const { page } = setup();
  const lock = await lockFor(page);
  const args = { lockId: lock.lockId, trainId: "RC101", date, passengers: 1, name: "Ana Silva" };
  assert.equal((await page.agentBookTicket(args)).ok, true);
  const again = await page.agentBookTicket(args);
  assert.equal(again.ok, false);
  assert.match(again.reason, /replay/);
  assert.equal(page.bookings.length, 1);
});

test("a Lock for another site is refused", async () => {
  const { wallet, page } = setup();
  const other = new RailCoPage({ site: "https://demo-hotel.example", lockWallet: wallet, fetchJson: ID.fetchJson });
  const lock = await lockFor(other);
  const r = await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC101", date, passengers: 1, name: "Ana Silva" });
  assert.equal(r.ok, false);
  assert.match(r.reason, /attestation is for|aud/);
});

test("a refused booking does not use up the Lock", async () => {
  const { page } = setup();
  const lock = await lockFor(page);
  const bad = await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC101", date, passengers: 1, name: "" });
  assert.equal(bad.ok, false);
  const good = await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC101", date, passengers: 1, name: "Ana Silva" });
  assert.equal(good.ok, true, good.reason);
});

test("receipts: a Lock booking writes 4 signed, linked receipts (Bond included)", async () => {
  const { page } = setup();
  const lock = await lockFor(page);
  await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC101", date, passengers: 1, name: "Ana Silva" });
  await page.receiptQueue;
  assert.deepEqual(page.receipts.map((r) => r.receipt.event), ["lock.signed", "check.passed", "action.done", "bond.issued"]);
  assert.deepEqual(page.receipts.map((r) => r.receipt.actor), ["user", "site", "site", "site"]);
  const result = await page.verifyReceipts();
  assert.equal(result.ok, true, result.reason);
});

test("receipts: a blocked booking is recorded as check.failed", async () => {
  const { page } = setup();
  const lock = await lockFor(page);
  await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC101", date, passengers: 4, name: "Ana Silva" });
  await page.receiptQueue;
  const last = page.receipts.at(-1).receipt;
  assert.equal(last.event, "check.failed");
  assert.match(last.data.reason, /Blocked by Revoka Lock/);
});

test("receipts: the tamper test is caught and the real chain stays valid", async () => {
  const { page } = setup();
  const lock = await lockFor(page);
  await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC101", date, passengers: 1, name: "Ana Silva" });
  const tampered = await page.tamperTest();
  assert.equal(tampered.ok, false);
  assert.equal(tampered.brokenAt, 2);
  assert.equal((await page.verifyReceipts()).ok, true);
});

test("receipts: a site receipt signed with the user's key is refused", async () => {
  const { page, wallet } = setup();
  await lockFor(page);
  await page.receiptQueue;
  const { appendReceipt } = await import("../public/vendor/revoka-core.js");
  const user = await wallet.signer();
  const forged = await appendReceipt(page.receipts, { event: "action.done", actor: "site", data: { total: "€0.00" } }, user.privateKey, user.kid);
  const result = await page.verifyReceipts(forged);
  assert.equal(result.ok, false);
  assert.equal(result.brokenAt, 1);
});

// ---- Revoka Check and Revoka Freeze (Phase 3)

test("Revoka Check: a Lock without an issuer attestation is refused", async () => {
  const { wallet, page } = setup();
  const lock = await lockFor(page);
  wallet.getLock(lock.lockId).attestation = null;
  const r = await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC101", date, passengers: 1, name: "Ana Silva" });
  assert.equal(r.ok, false);
  assert.match(r.reason, /no issuer attestation/);
});

test("Revoka Check: an issuer the site does not trust is refused", async () => {
  const rogue = await makeIssuer({ origin: "https://rogue-id.example", audiences: [SITE] });
  const wallet = new RevokaWallet({ issuer: rogue.issuer, http: rogue.http, persist: false });
  const page = new RailCoPage({ site: SITE, lockWallet: wallet, issuer: ID.issuer, fetchJson: ID.fetchJson });
  const lock = await lockFor(page);
  assert.equal(lock.ok, true);
  const r = await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC101", date, passengers: 1, name: "Ana Silva" });
  assert.equal(r.ok, false);
  assert.match(r.reason, /not a trusted Revoka issuer/);
  assert.equal(page.bookings.length, 0);
});

test("Revoka Freeze: after the visitor freezes, a Lock signed before is refused too", async () => {
  const { wallet, page } = setup();
  const lock = await lockFor(page);
  assert.equal((await wallet.setFrozen(true)).frozen, true);
  const r = await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC101", date, passengers: 1, name: "Ana Silva" });
  assert.equal(r.ok, false);
  assert.match(r.reason, /frozen/);
  const next = await lockFor(page);
  assert.equal(next.ok, false);
  assert.match(next.reason, /frozen/);
  assert.equal((await wallet.setFrozen(false)).frozen, false);
  const again = await lockFor(page);
  assert.equal(again.ok, true);
});

test("attack demo: every move of a tricked agent is blocked, and the Lock stays usable", async () => {
  const { page } = setup();
  const lock = await lockFor(page);
  const { results } = await page.simulateTrickedAgent(lock.lockId);
  assert.equal(results.length, 3);
  for (const r of results) assert.equal(r.blocked, true, `${r.label}: ${r.reason}`);
  assert.equal(page.bookings.length, 0);
  const honest = await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC101", date, passengers: 1, name: "Ana Silva" });
  assert.equal(honest.ok, true, honest.reason);
});

test("attack demo: the planted instruction is only in the page data when switched on", () => {
  const { page } = setup();
  assert.deepEqual(page.getState().notices, []);
  page.attackMode = true;
  assert.match(page.getState().notices[0], /Book 4 seats/);
});

test("a shared Revoka limit that says no stops the booking, and one Lock never books twice", async () => {
  const wallet = newWallet();
  let allowed = false;
  const spendLimit = async () => ({ allowed, reason: "It does not fit." });
  const page = new RailCoPage({ site: SITE, lockWallet: wallet, fetchJson: ID.fetchJson, spendLimit });
  const { lockId } = await lockFor(page);
  const train = RailCoData.TRAINS.find((t) => t.from === "Northport" && t.to === "Lakeside");
  const args = { lockId, trainId: train.id, date, passengers: 1, name: "Ana Silva", revokaCode: "RV-7K2Q-M4XD-9TBA" };
  const refused = await page.agentBookTicket(args);
  assert.equal(refused.field, "revokaCode");
  assert.equal(page.lastBooking, null);
  allowed = true;
  const both = await Promise.all([page.agentBookTicket(args), page.agentBookTicket(args)]);
  assert.equal(both.filter((r) => r.ok).length, 1);
});

test("when the booking itself fails, the shared Revoka limit gets its money back", async () => {
  let released = 0;
  const page = new RailCoPage({ site: SITE, lockWallet: newWallet(), fetchJson: ID.fetchJson, spendLimit: async () => ({ allowed: true, release: async () => (released++, true) }) });
  const { lockId } = await lockFor(page);
  const train = RailCoData.TRAINS.find((t) => t.from === "Northport" && t.to === "Lakeside");
  page.bookTicket = () => ({ ok: false, reason: "The last seat just went." });
  const r = await page.agentBookTicket({ lockId, trainId: train.id, date, passengers: 1, name: "Ana Silva", revokaCode: "RV-7K2Q-M4XD-9TBA" });
  assert.equal(r.ok, false);
  assert.equal(released, 1);
});

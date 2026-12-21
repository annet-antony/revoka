// Revoka Lock in RailCo: the agent can only book inside limits the user signed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RailCoPage } from "../public/js/app.js";
import { RailCoData } from "../public/js/railco-data.js";
import { RevokaWallet } from "../public/js/revoka-wallet.js";

const SITE = "https://railco.example";
const date = (() => { const d = new Date(); d.setDate(d.getDate() + 5); return RailCoData.today(d); })();

function setup() {
  const wallet = new RevokaWallet();
  const page = new RailCoPage({ site: SITE, lockWallet: wallet });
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
  const other = new RailCoPage({ site: "https://demo-hotel.example", lockWallet: wallet });
  const lock = await lockFor(other);
  const r = await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC101", date, passengers: 1, name: "Ana Silva" });
  assert.equal(r.ok, false);
  assert.match(r.reason, /aud/);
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

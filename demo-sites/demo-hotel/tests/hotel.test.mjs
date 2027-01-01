// Lumenlake Hotel: rooms, Revoka Lock, Revoka Bonds and Receipts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { HotelPage } from "../public/js/app.js";
import { HotelData } from "../public/js/hotel-data.js";
import { RevokaWallet } from "../public/js/revoka-wallet.js";
import { makeIssuer } from "../../../worker/test/fake-issuer.mjs";

const SITE = "https://hotel.example";
// A real Revoka ID issuer, in memory: Locks get attested, sites run Revoka Check.
const ID = await makeIssuer({ audiences: [SITE, "https://demo-hotel.example"] });
const newWallet = () => new RevokaWallet({ issuer: ID.issuer, http: ID.http, persist: false });
const checkIn = HotelData.addDays(HotelData.today(), 10);

function setup() {
  return new HotelPage({ site: SITE, lockWallet: newWallet(), fetchJson: ID.fetchJson });
}

async function lockFor(page, extra = {}) {
  return page.requestBookingLock({ checkIn, maxNights: 2, maxPriceEuros: 260, ...extra });
}

const STAY = { roomId: "LAKE", checkIn, nights: 2, guests: 2, name: "Ana Silva" };

test("search shows rooms that fit the guests, with the stay total", () => {
  const page = setup();
  const r = page.searchRooms(checkIn, 2, 3);
  assert.equal(r.ok, true);
  assert.deepEqual(r.rooms.map((x) => x.roomId), ["FAM"]);
  assert.equal(r.rooms[0].total, "€298.00");
  assert.equal(r.checkOut, HotelData.addDays(checkIn, 2));
});

test("bad stays are refused with a reason", () => {
  const page = setup();
  assert.equal(page.searchRooms("2001-01-01", 2, 2).ok, false);
  assert.equal(page.searchRooms(checkIn, 0, 2).field, "nights");
  assert.equal(page.checkBooking({ ...STAY, roomId: "STD", guests: 3 }).field, "guests");
});

test("a room is full when every one of its kind is booked on any night", () => {
  const page = setup();
  for (let i = 0; i < 3; i++) assert.equal(page.bookRoom({ ...STAY, roomId: "FAM", name: `Guest ${i}` }).ok, true);
  assert.equal(page.roomsLeft("FAM", checkIn, 2), 0);
  assert.equal(page.roomsLeft("FAM", HotelData.addDays(checkIn, 1), 1), 0);
  assert.equal(page.roomsLeft("FAM", HotelData.addDays(checkIn, 2), 1), 3);
  assert.equal(page.bookRoom({ ...STAY, roomId: "FAM" }).ok, false);
});

test("the agent books inside its Lock and gets an open Bond", async () => {
  const page = setup();
  const lock = await lockFor(page);
  const r = await page.agentBookRoom({ lockId: lock.lockId, ...STAY });
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.booking.total, "€238.00");
  assert.equal(r.bond.status, "open");
  assert.equal(page.bonds.get(r.bond.bondId).bond.intentJti, lock.lockId);
});

test("prompt injection: more nights or money than the Lock allows is blocked", async () => {
  const page = setup();
  const lock = await lockFor(page);
  const r = await page.agentBookRoom({ lockId: lock.lockId, ...STAY, nights: 5 });
  assert.equal(r.ok, false);
  assert.match(r.reason, /Blocked by Revoka Lock/);
  const lock2 = await lockFor(page, { maxPriceEuros: 100 });
  const r2 = await page.agentBookRoom({ lockId: lock2.lockId, ...STAY });
  assert.equal(r2.ok, false);
  assert.equal(page.bookings.length, 0);
});

test("a Lock for another check-in date or a used Lock books nothing", async () => {
  const page = setup();
  const lock = await lockFor(page);
  const other = await page.agentBookRoom({ lockId: lock.lockId, ...STAY, checkIn: HotelData.addDays(checkIn, 1) });
  assert.equal(other.ok, false);
  assert.equal((await page.agentBookRoom({ lockId: lock.lockId, ...STAY })).ok, true);
  const replay = await page.agentBookRoom({ lockId: lock.lockId, ...STAY, name: "Someone Else" });
  assert.equal(replay.ok, false);
  assert.equal(page.bookings.length, 1);
});

test("cancelling by Bond refunds, frees the room and gives a valid certificate", async () => {
  const page = setup();
  const lock = await lockFor(page);
  const r = await page.agentBookRoom({ lockId: lock.lockId, ...STAY });
  const left = page.roomsLeft("LAKE", checkIn, 2);
  const undo = await page.cancelBooking({ bondId: r.bond.bondId });
  assert.equal(undo.ok, true, undo.reason);
  assert.equal(undo.refund, "€238.00");
  assert.equal(page.roomsLeft("LAKE", checkIn, 2), left + 1);
  assert.equal((await page.verifyClosureFor(r.bond.bondId)).ok, true);
  assert.equal((await page.cancelBooking({ bondId: r.bond.bondId })).ok, false);
  const events = page.receipts.map((x) => x.receipt.event);
  assert.deepEqual(events, ["lock.signed", "check.passed", "action.done", "bond.issued", "undo.requested", "undo.done"]);
  assert.equal((await page.verifyReceipts()).ok, true);
  const tampered = await page.tamperTest();
  assert.equal(tampered.ok, false);
});

test("refund rule: all until 48 h before check-in, then all but the first night", () => {
  const booking = { checkIn: "2030-03-10", nights: ["2030-03-10", "2030-03-11"], totalCents: 23800 };
  const at = HotelPage.checkInSeconds(booking);
  assert.equal(HotelPage.refundCents(booking, at - 72 * 3600), 23800);
  assert.equal(HotelPage.refundCents(booking, at - 3600), 11900);
  assert.equal(HotelPage.refundCents(booking, at + 60), 0);
});

test("Revoka Freeze: a frozen wallet cannot book a room", async () => {
  const page = setup();
  const lock = await page.requestBookingLock({ checkIn, maxNights: 2, maxPriceEuros: 300 });
  assert.equal(lock.ok, true, lock.reason);
  await page.wallet.setFrozen(true);
  const r = await page.agentBookRoom({ lockId: lock.lockId, roomId: "STD", checkIn, nights: 2, guests: 2, name: "Ana Silva" });
  assert.equal(r.ok, false);
  assert.match(r.reason, /frozen/);
});

test("attack demo: every move of a tricked agent is blocked", async () => {
  const page = setup();
  const lock = await page.requestBookingLock({ checkIn, maxNights: 2, maxPriceEuros: 200 });
  const { results } = await page.simulateTrickedAgent(lock.lockId);
  for (const r of results) assert.equal(r.blocked, true, `${r.label}: ${r.reason}`);
  assert.equal(page.bookings.length, 0);
});

test("Undo my trip: undoes every open booking", async () => {
  const page = setup();
  for (const n of [0, 3]) {
    const ci = HotelData.addDays(checkIn, n);
    const lock = await page.requestBookingLock({ checkIn: ci, maxNights: 2, maxPriceEuros: 260 });
    assert.equal((await page.agentBookRoom({ lockId: lock.lockId, roomId: "LAKE", checkIn: ci, nights: 2, guests: 2, name: "Ana Silva" })).ok, true);
  }
  assert.equal(page.tripToUndo().length, 2);
  const r = await page.undoTrip();
  assert.equal(r.undone, 2);
});

test("a shared Revoka limit: the booking is recorded, or refused and the Lock stays usable", async () => {
  const asked = [];
  let answer = { allowed: false, reason: "€238 is more than is left." };
  const page = new HotelPage({ site: SITE, lockWallet: newWallet(), fetchJson: ID.fetchJson, spendLimit: async (p) => (asked.push(p), answer) });
  const { lockId } = await lockFor(page);
  const args = { lockId, ...STAY, revokaCode: "RV-7K2Q-M4XD-9TBA" };
  const refused = await page.agentBookRoom(args);
  assert.equal(refused.field, "revokaCode");
  assert.equal(page.bookings.length, 0);
  answer = { allowed: true, left: 2 };
  assert.equal((await page.agentBookRoom(args)).ok, true);
  assert.deepEqual(asked[1], { code: args.revokaCode, total: 238, currency: "EUR", ref: lockId });
});

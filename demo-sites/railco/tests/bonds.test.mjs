// Revoka Bonds in RailCo: every booking gets a signed undo promise, and cancelling
// keeps it with a signed closure certificate.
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

async function bookWithAgent() {
  const page = new RailCoPage({ site: SITE, lockWallet: newWallet(), fetchJson: ID.fetchJson });
  const lock = await page.requestBookingLock({ from: "Northport", to: "Lakeside", date, maxPassengers: 1, maxPriceEuros: 40 });
  const result = await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC101", date, passengers: 1, name: "Ana Silva" });
  assert.equal(result.ok, true, result.reason);
  return { page, result, lock };
}

test("an agent booking comes with an open Bond linked to its Lock", async () => {
  const { page, result, lock } = await bookWithAgent();
  assert.ok(result.bond.bondId);
  assert.equal(result.bond.status, "open");
  assert.equal(result.bond.refundNow, result.booking.total);
  const entry = page.bonds.get(result.bond.bondId);
  assert.equal(entry.bond.intentJti, lock.lockId);
  assert.equal(entry.bond.undo.requiresUserConfirmation, true);
  assert.ok(page.getState().bonds.some((b) => b.bondId === result.bond.bondId));
});

test("cancelling by Bond refunds, frees the seat and gives a valid closure certificate", async () => {
  const { page, result } = await bookWithAgent();
  const seatsBefore = page.seatsLeft("RC101", date);
  const undo = await page.cancelBooking({ bondId: result.bond.bondId });
  assert.equal(undo.ok, true, undo.reason);
  assert.equal(undo.refund, result.booking.total);
  assert.equal(undo.closureCertificate.outcome, "undone");
  assert.equal(page.seatsLeft("RC101", date), seatsBefore + 1);
  assert.equal((await page.verifyClosureFor(result.bond.bondId)).ok, true);
  const events = page.receipts.map((r) => r.receipt.event);
  assert.ok(events.includes("bond.issued") && events.includes("undo.requested") && events.includes("undo.done"));
  assert.equal((await page.verifyReceipts()).ok, true);
});

test("a Bond can be used to undo only once", async () => {
  const { page, result } = await bookWithAgent();
  assert.equal((await page.cancelBooking({ bondId: result.bond.bondId })).ok, true);
  const again = await page.cancelBooking({ bondId: result.bond.bondId });
  assert.equal(again.ok, false);
  assert.match(again.reason, /already closed/);
});

test("an unknown Bond cancels nothing", async () => {
  const { page } = await bookWithAgent();
  const r = await page.cancelBooking({ bondId: "made-up" });
  assert.equal(r.ok, false);
  assert.equal(page.bookings[0].status, "booked");
});

test("a forged Bond (refund changed) is refused and nothing is cancelled", async () => {
  const { page, result } = await bookWithAgent();
  const entry = page.bonds.get(result.bond.bondId);
  const [h, p, s] = entry.token.split(".");
  const payload = JSON.parse(Buffer.from(p, "base64url"));
  payload.undo.refundCents = 999999;
  entry.token = [h, Buffer.from(JSON.stringify(payload)).toString("base64url"), s].join(".");
  const r = await page.cancelBooking({ bondId: result.bond.bondId });
  assert.equal(r.ok, false);
  assert.equal(page.bookings[0].status, "booked");
});

test("refund rule: full until 24 h before departure, then half, nothing after", () => {
  const booking = { date: "2030-01-10", depart: "09:00", totalCents: 5000 };
  const departs = RailCoPage.departureSeconds(booking);
  assert.equal(RailCoPage.refundCents(booking, departs - 48 * 3600), 5000);
  assert.equal(RailCoPage.refundCents(booking, departs - 3600), 2500);
  assert.equal(RailCoPage.refundCents(booking, departs + 60), 0);
});

test("Undo my trip: undoes every open Bond, each with its own closure certificate", async () => {
  const { page } = await bookWithAgent();
  const lock = await page.requestBookingLock({ from: "Northport", to: "Lakeside", date, maxPassengers: 1, maxPriceEuros: 40 });
  assert.equal((await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC103", date, passengers: 1, name: "Ana Silva" })).ok, true);
  assert.equal(page.tripToUndo().length, 2);
  const r = await page.undoTrip();
  assert.equal(r.ok, true);
  assert.equal(r.undone, 2);
  assert.equal(page.tripToUndo().length, 0);
  for (const entry of page.bonds.values()) assert.equal(entry.closure.certificate.outcome, "undone");
});

// Node tests for RailCo's page logic (no browser needed). Run: npm test -w @revoka/demo-railco
import { test } from "node:test";
import assert from "node:assert/strict";
import { RailCoPage } from "../public/js/app.js";
import { RailCoData } from "../public/js/railco-data.js";

function inDays(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return RailCoData.today(d);
}

test("search finds the Northport to Lakeside trains", () => {
  const page = new RailCoPage();
  const r = page.searchTrains("Northport", "Lakeside", inDays(3));
  assert.equal(r.ok, true);
  assert.deepEqual(r.trains.map((t) => t.trainId), ["RC101", "RC103", "RC105"]);
});

test("search refuses an unknown station and a past date", () => {
  const page = new RailCoPage();
  assert.equal(page.searchTrains("Atlantis", "Lakeside", inDays(3)).ok, false);
  assert.equal(page.searchTrains("Northport", "Lakeside", inDays(-1)).field, "date");
});

test("booking takes seats and returns a code", () => {
  const page = new RailCoPage();
  const date = inDays(5);
  const r = page.bookTicket({ trainId: "RC201", date, passengers: 2, name: "Ana Silva" });
  assert.equal(r.ok, true);
  assert.match(r.booking.code, /^RC-[A-Z0-9]{4}$/);
  assert.equal(r.booking.total, "€90.00");
  assert.equal(page.seatsLeft("RC201", date), 28);
});

test("booking refuses too many passengers and changes nothing", () => {
  const page = new RailCoPage();
  const date = inDays(5);
  const r = page.bookTicket({ trainId: "RC101", date, passengers: 9, name: "Ana Silva" });
  assert.equal(r.ok, false);
  assert.equal(r.field, "passengers");
  assert.equal(page.bookings.length, 0);
});

test("checkBooking never books", () => {
  const page = new RailCoPage();
  const r = page.checkBooking({ trainId: "RC101", date: inDays(2), passengers: 1, name: "Ana Silva" });
  assert.equal(r.ok, true);
  assert.equal(page.bookings.length, 0);
});

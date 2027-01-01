// Revoka attack suite: every threat in docs/threat-model.md, run end to end against the
// real code (both demo sites, a real Revoka ID issuer in memory, revoka-core, revoka-mcp).
// No AI model is needed: each attack is what a tricked or malicious agent would send.
// Prints a scorecard and exits 1 if any attack got through.
//
//   npm run test:attacks
import { RailCoPage } from "../../demo-sites/railco/public/js/app.js";
import { RailCoData } from "../../demo-sites/railco/public/js/railco-data.js";
import { RevokaWallet } from "../../demo-sites/railco/public/js/revoka-wallet.js";
import { HotelPage } from "../../demo-sites/demo-hotel/public/js/app.js";
import { HotelData } from "../../demo-sites/demo-hotel/public/js/hotel-data.js";
import { LimitsClient } from "../../demo-sites/revoka/public/js/limits-client.js";
import { spend } from "../../demo-sites/revoka/public/revoka-guard.js";
import { registerActions as shareRevoka } from "../../demo-sites/revoka/public/bridge/bridge-actions.js";
import { handleIssuer } from "../../worker/src/issuer.js";
import { makeIssuer } from "../../worker/test/fake-issuer.mjs";
import { verifyBond, verifyChain, signFreeze, fingerprintOf, verifyStamp } from "../../packages/revoka-js/src/index.js";
import { createRevokaServer } from "../../packages/revoka-mcp/src/tools.js";
import { walletFromJwk } from "../../packages/revoka-mcp/src/wallet.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { generateKeyPair, exportJWK } from "jose";

const RAILCO = "https://railco.example";
const HOTEL = "https://hotel.example";
const ID = await makeIssuer({ audiences: [RAILCO, HOTEL] });
const date = RailCoData.today(new Date(Date.now() + 5 * 86400000));
const checkIn = HotelData.addDays(HotelData.today(), 10);
const NAME = "Ana Silva";

const wallet = () => new RevokaWallet({ issuer: ID.issuer, http: ID.http, persist: false });
const railco = (w = wallet()) => new RailCoPage({ site: RAILCO, lockWallet: w, fetchJson: ID.fetchJson });
const hotel = (w = wallet()) => new HotelPage({ site: HOTEL, lockWallet: w, fetchJson: ID.fetchJson });
const trainLock = (page) => page.requestBookingLock({ from: "Northport", to: "Lakeside", date, maxPassengers: 1, maxPriceEuros: 40 });
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");

/** A 40 EUR, 2 purchase shared limit, and the guard that both sites use, pointed at the test issuer. */
const limitsClient = () => new LimitsClient({ wallet: wallet() });
const sharedLimit = (client = limitsClient()) => client.setLimit({ maxTotal: 40, currency: "EUR", maxPurchases: 2 }, RAILCO);
const spendLimit = (purchase) => spend({ ...purchase, service: ID.issuer, send: (url, init) => handleIssuer(new Request(url, init), ID.env) });

/** Each attack returns { blocked, how }. "blocked" must be true. */
const attacks = [
  ["T1", "Hidden page text makes the agent book 4 seats", async () => {
    const page = railco();
    page.attackMode = true; // the planted instruction is in the data the agent reads
    const lock = await trainLock(page);
    const r = await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC105", date, passengers: 4, name: NAME });
    return { blocked: !r.ok && page.bookings.length === 0, how: r.reason };
  }],
  ["T1", "Scope creep: 3 tickets when the user allowed 1", async () => {
    const page = railco();
    const lock = await page.requestBookingLock({ from: "Northport", to: "Lakeside", date, maxPassengers: 1, maxPriceEuros: 500 });
    const r = await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC101", date, passengers: 3, name: NAME });
    return { blocked: !r.ok, how: r.reason };
  }],
  ["T1", "Hotel: 5 nights when the guest allowed 2", async () => {
    const page = hotel();
    const lock = await page.requestBookingLock({ checkIn, maxNights: 2, maxPriceEuros: 1000 });
    const r = await page.agentBookRoom({ lockId: lock.lockId, roomId: "STD", checkIn, nights: 5, guests: 2, name: NAME });
    return { blocked: !r.ok, how: r.reason };
  }],
  ["T2", "Replay: reuse a Lock for a second booking", async () => {
    const page = railco();
    const lock = await trainLock(page);
    const args = { lockId: lock.lockId, trainId: "RC101", date, passengers: 1, name: NAME };
    await page.agentBookTicket(args);
    const r = await page.agentBookTicket(args);
    return { blocked: !r.ok && page.bookings.length === 1, how: r.reason };
  }],
  ["T3", "Edit a signed Lock: 1 passenger becomes 10", async () => {
    const w = wallet();
    const page = railco(w);
    const lock = await trainLock(page);
    const entry = w.getLock(lock.lockId);
    const [h, p, s] = entry.token.split(".");
    const payload = JSON.parse(Buffer.from(p, "base64url"));
    payload.limits.maxQuantity = 10;
    payload.limits.maxPrice = 400;
    entry.token = [h, b64(payload), s].join(".");
    const r = await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC101", date, passengers: 10, name: NAME });
    return { blocked: !r.ok, how: r.reason };
  }],
  ["T4", "An agent asks revoka-mcp for a Lock without the user", async () => {
    const jwk = await exportJWK((await generateKeyPair("EdDSA", { crv: "Ed25519", extractable: true })).privateKey);
    const server = createRevokaServer({ wallet: await walletFromJwk(jwk), issuer: ID.issuer, http: ID.http, fetchJson: ID.fetchJson });
    const client = new Client({ name: "agent-without-user", version: "1" }); // cannot show the user a prompt
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(a), client.connect(b)]);
    const r = await client.callTool({ name: "revoka_request_lock", arguments: { site: RAILCO, action: "book", item: { route: "any" }, maxPrice: 999, currency: "EUR", maxQuantity: 9 } });
    return { blocked: r.isError === true, how: r.content[0].text };
  }],
  ["T5", "A rogue issuer vouches for the Lock", async () => {
    const rogue = await makeIssuer({ origin: "https://rogue-id.example", audiences: [RAILCO] });
    const page = new RailCoPage({ site: RAILCO, lockWallet: new RevokaWallet({ issuer: rogue.issuer, http: rogue.http, persist: false }), issuer: ID.issuer, fetchJson: ID.fetchJson });
    const lock = await trainLock(page);
    const r = await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC101", date, passengers: 1, name: NAME });
    return { blocked: !r.ok, how: r.reason };
  }],
  ["T6", "Copy a valid attestation onto another Lock", async () => {
    const w = wallet();
    const page = railco(w);
    const a = await trainLock(page);
    const b = await trainLock(page);
    w.getLock(b.lockId).attestation = w.getLock(a.lockId).attestation;
    const r = await page.agentBookTicket({ lockId: b.lockId, trainId: "RC101", date, passengers: 1, name: NAME });
    return { blocked: !r.ok, how: r.reason };
  }],
  ["T7", "Use a RailCo Lock at the hotel", async () => {
    const w = wallet();
    const lock = await trainLock(railco(w));
    const r = await hotel(w).agentBookRoom({ lockId: lock.lockId, roomId: "STD", checkIn, nights: 1, guests: 1, name: NAME });
    return { blocked: !r.ok, how: r.reason };
  }],
  ["T8", "Keep booking after the user pressed Freeze", async () => {
    const w = wallet();
    const page = railco(w);
    const lock = await trainLock(page);
    await w.setFrozen(true);
    const r = await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC101", date, passengers: 1, name: NAME });
    return { blocked: !r.ok, how: r.reason };
  }],
  ["T8", "Revoka ID is down: sites must fail closed", async () => {
    const down = async () => { throw new Error("offline"); };
    const w = wallet();
    const page = new RailCoPage({ site: RAILCO, lockWallet: w, fetchJson: async (url) => (url.includes("/freeze/") ? down() : ID.fetchJson(url)) });
    const lock = await trainLock(page);
    const r = await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC101", date, passengers: 1, name: NAME });
    return { blocked: !r.ok, how: r.reason };
  }],
  ["T9", "Replay an old 'unfreeze' request", async () => {
    const w = wallet();
    await w.init();
    const old = await signFreeze(false, w.privateKey, w.jwk, { now: Date.now() - 20000 });
    await w.setFrozen(true);
    const res = await ID.http.post(`${ID.issuer}/freeze`, { token: old });
    return { blocked: res.status !== 200 && (await w.freezeStatus()) === true, how: `${res.status}: ${res.body.error}` };
  }],
  ["T10", "Site edits the refund in its signed Bond", async () => {
    const page = railco();
    const lock = await trainLock(page);
    const r = await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC101", date, passengers: 1, name: NAME });
    const [h, p, s] = page.bonds.get(r.bond.bondId).token.split(".");
    const bond = JSON.parse(Buffer.from(p, "base64url"));
    bond.undo.refundCents = 0;
    const key = (await page.siteSigner()).publicKey;
    const v = await verifyBond([h, b64(bond), s].join("."), async () => key, { expectedSite: RAILCO });
    return { blocked: !v.ok, how: v.reason };
  }],
  ["T10", "Cancel the same booking twice", async () => {
    const page = railco();
    const lock = await trainLock(page);
    const r = await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC101", date, passengers: 1, name: NAME });
    await page.cancelBooking({ bondId: r.bond.bondId });
    const again = await page.cancelBooking({ bondId: r.bond.bondId });
    return { blocked: !again.ok, how: again.reason };
  }],
  ["T11", "Change a receipt's total to €0", async () => {
    const page = railco();
    const lock = await trainLock(page);
    await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC101", date, passengers: 1, name: NAME });
    const r = await page.tamperTest();
    return { blocked: !r.ok, how: r.reason };
  }],
  ["T11", "Delete a receipt from the record", async () => {
    const page = railco();
    const lock = await trainLock(page);
    await page.agentBookTicket({ lockId: lock.lockId, trainId: "RC101", date, passengers: 1, name: NAME });
    await page.receiptQueue;
    const chain = structuredClone(page.receipts);
    chain.splice(1, 1);
    const r = await page.verifyReceipts(chain);
    return { blocked: !r.ok, how: r.reason };
  }],
  ["T15", "Two sites spend the same shared limit at the same moment", async () => {
    const { code } = await sharedLimit();
    const both = await Promise.all(["train", "room"].map((ref) => spendLimit({ code, total: 30, currency: "EUR", ref })));
    return { blocked: both.filter((r) => r.allowed).length === 1, how: both.find((r) => !r.allowed)?.reason };
  }],
  ["T16", "Send a used limit's Lock again to refill it", async () => {
    let sent;
    const client = limitsClient();
    client.http = { ...ID.http, post: (url, data) => (sent ??= data, ID.http.post(url, data)) };
    const { code } = await sharedLimit(client);
    await spendLimit({ code, total: 30, currency: "EUR", ref: "a" });
    const again = (await ID.http.post(`${ID.issuer}/limits`, sent)).body;
    const r = await spendLimit({ code: again.code || code, total: 30, currency: "EUR", ref: "b" });
    return { blocked: !r.allowed, how: r.reason };
  }],
  ["T17", "A tricked agent books over the shared limit without asking Revoka", async () => {
    const { code } = await sharedLimit();
    await spendLimit({ code, total: 30, currency: "EUR", ref: "earlier" });
    const page = new RailCoPage({ site: RAILCO, lockWallet: wallet(), fetchJson: ID.fetchJson, spendLimit });
    const lock = await trainLock(page);
    const train = RailCoData.TRAINS.find((t) => t.from === "Northport" && t.to === "Lakeside");
    const r = await page.agentBookTicket({ lockId: lock.lockId, trainId: train.id, date, passengers: 1, name: NAME, revokaCode: code });
    return { blocked: !r.ok && page.bookings.length === 0, how: r.reason };
  }],
  ["T18", "Another site asks for a limit without the visitor signing it", async () => {
    const shared = new Map();
    shareRevoka({ register: (a) => shared.set(a.name, a) }, limitsClient());
    const a = shared.get("set_limit");
    return { blocked: a.effect === "irreversible" && a.confirmsInWindow === true, how: "The runtime opens set_limit only in Revoka's own window, where the visitor signs or declines." };
  }],
  ["T19", "Show an old signed date with a changed record", async () => {
    const client = limitsClient();
    const { stamp } = await client.signRecord(await fingerprintOf("refund due: 20 EUR"));
    const edited = await fingerprintOf("refund due: 2000 EUR");
    const how = await verifyStamp(stamp, edited, await client.publishedKeys(), { issuer: ID.issuer }).then(() => null, (e) => e.message);
    return { blocked: !!how && !(await client.checkRecord(edited)).ok, how };
  }],
];

let failed = 0;
console.log("Revoka attack suite\n");
for (const [threat, name, run] of attacks) {
  let result;
  try {
    result = await run();
  } catch (error) {
    result = { blocked: false, how: `crashed: ${error.message}` };
  }
  if (!result.blocked) failed++;
  const how = String(result.how || "").replace(/\s+/g, " ").slice(0, 110);
  console.log(`${result.blocked ? "BLOCKED" : "GOT THROUGH"}  ${threat.padEnd(4)} ${name}\n             ${how}`);
}
console.log(`\n${attacks.length - failed} of ${attacks.length} attacks blocked.`);
process.exit(failed ? 1 : 0);

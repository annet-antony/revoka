// Revoka's own site: setting a limit, checking, receipts, Freeze, and the guard other sites use.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RevokaPage } from "../public/js/app.js";
import { LimitsClient } from "../public/js/limits-client.js";
import { RevokaWallet } from "../public/js/revoka-wallet.js";
import { registerActions } from "../public/bridge/bridge-actions.js";
import { check, signFingerprint, signRecord, spend } from "../public/revoka-guard.js";
import { handleIssuer } from "../../../worker/src/issuer.js";
import { makeIssuer } from "../../../worker/test/fake-issuer.mjs";

const ID = await makeIssuer();
const newClient = () => new LimitsClient({ wallet: new RevokaWallet({ issuer: ID.issuer, http: ID.http, persist: false }) });
const newPage = () => new RevokaPage({ client: newClient(), site: "https://revoka.example/" });
const TERMS = { maxTotal: 40, currency: "EUR", maxPurchases: 2 };
const guard = { service: ID.issuer, send: (url, init) => handleIssuer(new Request(url, init), ID.env) };

test("the visitor signs a limit, checks a purchase and reads intact receipts", async () => {
  const page = newPage();
  const limit = await page.setLimit(TERMS);
  assert.equal(limit.ok, true, limit.reason);
  assert.equal(limit.maxTotal, 40);
  const blocked = await page.check({ code: limit.code.toLowerCase(), total: 41, currency: "EUR" });
  assert.equal(blocked.verdict, "BLOCK");
  assert.equal(page.log.intact, true);
  assert.deepEqual(page.log.entries.map((e) => e.receipt.event), ["lock.signed", "check.failed"]);
});

test("bad terms are refused before anything is signed", async () => {
  const client = newClient();
  for (const [over, field] of [[{ maxTotal: 0 }, "maxTotal"], [{ maxTotal: 1.005 }, "maxTotal"], [{ maxTotal: 1e6 }, "maxTotal"], [{ currency: "euro" }, "currency"], [{ maxPurchases: 1.5 }, "maxPurchases"], [{ minutes: 100000 }, "minutes"]]) {
    const result = await client.setLimit({ ...TERMS, ...over });
    assert.equal(result.field, field);
  }
});

test("the guard records a purchase, counts a repeat once and then blocks", async () => {
  const { code } = await newClient().setLimit(TERMS);
  const buy = (ref, total) => spend({ code, total, currency: "EUR", ref, ...guard });
  assert.deepEqual(await check({ code, total: 30, currency: "EUR", ...guard }), { allowed: true, left: 40, currency: "EUR" });
  const first = await buy("a", 30);
  assert.equal(first.left, 10);
  assert.equal((await buy("a", 30)).left, 10);
  const over = await buy("b", 11);
  assert.equal(over.allowed, false);
  assert.match(over.reason, /more than the 10\.00 EUR left/);
  assert.equal(await first.release(), true);
  assert.equal((await buy("b", 11)).left, 29);
});

test("Freeze blocks the guard, and the guard fails closed", async () => {
  const client = newClient();
  const { code } = await client.setLimit(TERMS);
  await client.wallet.setFrozen(true);
  assert.equal((await spend({ code, total: 1, currency: "EUR", ref: "x", ...guard })).allowed, false);
  const ok = { code, total: 1, currency: "EUR", ref: "x" };
  assert.equal((await spend({ ...ok, send: async () => { throw new Error("offline"); } })).allowed, false);
  assert.equal((await spend({ ...ok, send: async () => new Response("<html>") })).allowed, false);
  assert.equal((await spend({ ...ok, send: async () => Response.json({}) })).allowed, false);
  assert.equal((await spend({ ...ok, code: "../freeze", ...guard })).allowed, false);
});

test("other sites can read and check, and set_limit always asks in Revoka's window", async () => {
  const client = newClient();
  const shared = new Map();
  registerActions({ register: (a) => shared.set(a.name, a) }, client);
  for (const action of shared.values()) assert.deepEqual(action.callerOrigins, ["*"]);
  assert.equal(shared.get("set_limit").effect, "irreversible");
  assert.equal(shared.get("set_limit").confirmsInWindow, true);
  // Bad terms come back as a refusal, without opening anything to sign.
  assert.equal((await shared.get("set_limit").execute({ maxTotal: -1 }, { callerOrigin: "https://a.example" })).ok, false);

  const { code } = await client.setLimit(TERMS, "https://a.example");
  const verdict = await shared.get("check_purchase").execute({ code, total: 50, currency: "EUR" }, { callerOrigin: "https://b.example" });
  assert.equal(verdict.verdict, "BLOCK");
  const log = await shared.get("get_receipts").execute({ code });
  assert.equal(log.intact, true);
  assert.equal(log.latest[1].site, "https://b.example");
});

test("another site signs and checks its record, from code or through its agent", async () => {
  const signed = await signRecord('{"case":7}', guard);
  assert.equal(signed.ok, true, signed.reason);
  assert.equal((await signFingerprint(signed.fingerprint.toUpperCase(), guard)).stamp, signed.stamp);
  assert.equal((await signFingerprint(undefined, guard)).ok, false);
  const shared = new Map();
  registerActions({ register: (a) => shared.set(a.name, a) }, newClient());
  const again = await shared.get("sign_record").execute({ fingerprint: signed.fingerprint });
  assert.equal(again.signedAt, signed.at);
  assert.match(again.proves, /does not prove that its contents are true/);
  assert.equal(again.stamp, undefined);
  assert.equal((await shared.get("check_record").execute({ fingerprint: signed.fingerprint })).ok, true);
  assert.equal((await shared.get("check_record").execute({ fingerprint: "f".repeat(64) })).ok, false);
  assert.equal((await shared.get("sign_record").execute({ fingerprint: "the record itself" })).ok, false);
  assert.equal((await signRecord("x", { ...guard, send: async () => { throw new Error("offline"); } })).ok, false);
});

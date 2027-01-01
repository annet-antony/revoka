import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPair, exportJWK, calculateJwkThumbprint, importJWK } from "jose";
import { signLock } from "../../packages/revoka-js/src/lock.js";
import { signFreeze } from "../../packages/revoka-js/src/freeze.js";
import { verifyChain } from "../../packages/revoka-js/src/receipts.js";
import { MAX_RECEIPTS, MAX_RELEASES, toCents } from "../src/limits.js";
import { makeIssuer } from "./fake-issuer.mjs";

const ID = await makeIssuer();
const keys = await generateKeyPair("EdDSA", { crv: "Ed25519", extractable: true });
const { kty, crv, x } = await exportJWK(keys.publicKey);
const jwk = { kty, crv, x };
const kid = await calculateJwkThumbprint(jwk);

const sign = (over = {}, opts = {}) =>
  signLock({
    jti: crypto.randomUUID(), iss: "revoka", sub: "user", aud: ID.issuer, action: "spend",
    item: { askedBy: "https://shop.example" }, limits: { maxPrice: 40, currency: "EUR", maxQuantity: 2 },
    confirmed: { by: "user", at: Math.floor(Date.now() / 1000) }, ...over,
  }, opts.key || keys.privateKey, kid, { jwk, ...opts });
const create = async (...args) => (await ID.http.post(`${ID.issuer}/limits`, { lock: await sign(...args) })).body;
const ask = async (code, op, data) => (await ID.http.post(`${ID.issuer}/limits/${code}/${op}`, { currency: "EUR", ...data }));

test("the example: 1 item and €20 allowed, two for €31 is blocked", async () => {
  const { code } = await create({ limits: { maxPrice: 20, currency: "EUR", maxQuantity: 1 } });
  assert.match(code, /^RV-.{4}-.{4}-.{4}$/);
  const { body } = await ask(code, "check", { total: 31 });
  assert.equal(body.verdict, "BLOCK");
  assert.match(body.reasons[0], /31\.00 EUR is more than the 20\.00 EUR left/);
  assert.equal((await ask(code, "check", { total: 20 })).body.verdict, "ALLOW");
});

test("a check spends nothing; purchases on different sites share one limit", async () => {
  const { code } = await create();
  await ask(code, "check", { total: 30 });
  const first = (await ask(code, "spend", { total: 28, ref: "train", site: "https://a.example" })).body;
  assert.deepEqual([first.verdict, first.left, first.purchasesLeft], ["ALLOW", 12, 1]);
  const second = (await ask(code, "spend", { total: 12.01, ref: "room", site: "https://b.example" })).body;
  assert.equal(second.verdict, "BLOCK");
  assert.equal(second.left, 12);
});

test("two purchases at the same moment cannot spend the same money", async () => {
  const { code } = await create();
  const both = await Promise.all(["a", "b"].map((ref) => ask(code, "spend", { total: 30, ref })));
  assert.deepEqual(both.map((r) => r.body.verdict).sort(), ["ALLOW", "BLOCK"]);
});

test("the same purchase sent twice counts once; its ref cannot be reused for another amount", async () => {
  const { code } = await create();
  await ask(code, "spend", { total: 10, ref: "order-1" });
  assert.equal((await ask(code, "spend", { total: 10, ref: "order-1" })).body.left, 30);
  assert.equal((await ask(code, "spend", { total: 11, ref: "order-1" })).body.verdict, "BLOCK");
});

test("sending the signed limit again does not refill it", async () => {
  const lock = await sign();
  const { code } = (await ID.http.post(`${ID.issuer}/limits`, { lock })).body;
  await ask(code, "spend", { total: 40, ref: "all" });
  const again = (await ID.http.post(`${ID.issuer}/limits`, { lock })).body;
  assert.equal(again.code, code);
  assert.equal(again.left, 0);
});

test("refuses a limit that another key signed, for another site, or for another action", async () => {
  const other = await generateKeyPair("EdDSA", { crv: "Ed25519" });
  for (const bad of [await sign({}, { key: other.privateKey }), await sign({ aud: "https://evil.example" }), await sign({ action: "book" }), "junk"]) {
    const { status, body } = await ID.http.post(`${ID.issuer}/limits`, { lock: bad });
    assert.equal(status, 400);
    assert.equal(body.ok, false);
  }
});

test("currency, expiry and bad input", async () => {
  const { code } = await create();
  assert.equal((await ask(code, "check", { total: 5, currency: "USD" })).body.verdict, "BLOCK");
  const old = await create({}, { now: Date.now() - 599_000, lifetimeSeconds: 600 });
  await new Promise((r) => setTimeout(r, 1100));
  assert.match((await ask(old.code, "check", { total: 5 })).body.reasons[0], /expired/);
  assert.equal((await ask(code, "check", { total: -1 })).status, 400);
  assert.equal((await ask(code, "check", { total: "5" })).status, 400);
  assert.equal((await ask(code, "spend", { total: 5 })).status, 400);
  assert.equal((await ask("RV-0000-0000-0000", "check", { total: 5 })).status, 404);
  assert.equal(toCents(0.1 + 0.2), 30);
  assert.equal(toCents(1.005), null);
});

test("Freeze blocks a limit that was already signed, and new ones; unfreezing restores it", async () => {
  const { code } = await create();
  const freeze = async (on) => ID.http.post(`${ID.issuer}/freeze`, { token: await signFreeze(on, keys.privateKey, jwk) });
  assert.equal((await freeze(true)).status, 200);
  assert.match((await ask(code, "spend", { total: 5, ref: "x" })).body.reasons[0], /froze/);
  assert.equal((await ID.http.post(`${ID.issuer}/limits`, { lock: await sign() })).status, 423);
  await new Promise((r) => setTimeout(r, 5));
  await freeze(false);
  assert.equal((await ask(code, "spend", { total: 5, ref: "x" })).body.verdict, "ALLOW");
});

test("the receipts verify with Revoka ID's published key, and an edit shows", async () => {
  const { code } = await create();
  await ask(code, "check", { total: 99, site: "https://shop.example/path?q=1" });
  await ask(code, "spend", { total: 10, ref: "r" });
  const { receipts } = (await ID.http.get(`${ID.issuer}/limits/${code}/receipts`)).body;
  assert.deepEqual(receipts.map((r) => r.receipt.event), ["lock.signed", "check.failed", "action.done"]);
  assert.equal(receipts[1].receipt.data.site, "https://shop.example");
  const doc = (await ID.http.get(`${ID.issuer}/.well-known/revoka.json`)).body;
  const key = async (k) => importJWK({ ...doc.keys.keys.find((j) => j.kid === k), alg: "EdDSA" }, "EdDSA");
  assert.equal((await verifyChain(receipts, key)).ok, true);
  receipts[1].receipt.data.total = 1;
  assert.equal((await verifyChain(receipts, key)).ok, false);
});

test("the log is capped, but purchases are always in it", async () => {
  const { code } = await create();
  for (let i = 0; i < MAX_RECEIPTS + 5; i++) await ask(code, "check", { total: 1 });
  await ask(code, "spend", { total: 1, ref: "late" });
  const { receipts } = (await ID.http.get(`${ID.issuer}/limits/${code}/receipts`)).body;
  assert.equal(receipts.length, MAX_RECEIPTS + 1);
  assert.equal(receipts.at(-1).receipt.event, "action.done");
});

test("a failed purchase gives its money back once, and only to the buyer that holds its key", async () => {
  const { code } = await create();
  const spent = (await ask(code, "spend", { total: 30, ref: "r" })).body;
  assert.ok(spent.releaseKey);
  assert.equal((await ask(code, "spend", { total: 30, ref: "r" })).body.releaseKey, undefined);
  for (const bad of [{ ref: "r" }, { ref: "r", releaseKey: "guess" }, { ref: "other", releaseKey: spent.releaseKey }, { ref: "constructor", releaseKey: spent.releaseKey }]) {
    assert.equal((await ask(code, "release", bad)).status, 403);
  }
  const back = (await ask(code, "release", { ref: "r", releaseKey: spent.releaseKey })).body;
  assert.deepEqual([back.left, back.purchasesLeft], [40, 2]);
  assert.equal((await ask(code, "release", { ref: "r", releaseKey: spent.releaseKey })).status, 403);
  const { receipts } = (await ID.http.get(`${ID.issuer}/limits/${code}/receipts`)).body;
  assert.equal(receipts.at(-1).receipt.event, "undo.done");
});

test("a limit can take back only so many purchases", async () => {
  const { code } = await create();
  let status;
  for (let i = 0; i <= MAX_RELEASES; i++) {
    const { releaseKey } = (await ask(code, "spend", { total: 1, ref: `r${i}` })).body;
    ({ status } = await ask(code, "release", { ref: `r${i}`, releaseKey }));
    assert.equal(status, i < MAX_RELEASES ? 200 : 409);
  }
});

test("a shared limit may last 24 hours, never longer", async () => {
  const hours = async (h) => (Date.parse((await create({}, { lifetimeSeconds: h * 3600 })).expiresAt) - Date.now()) / 3600_000;
  assert.ok(Math.abs((await hours(24)) - 24) < 0.01);
  assert.ok((await hours(48)) <= 24);
});

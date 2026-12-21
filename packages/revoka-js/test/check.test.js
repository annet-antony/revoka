import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPair, exportJWK, calculateJwkThumbprint } from "jose";
import { signLock } from "../src/lock.js";
import { attestLock, verifyAttestedLock, resolveKeys } from "../src/check.js";
import { signFreeze, verifyFreeze, isFrozen } from "../src/freeze.js";

const ISSUER = "https://revoka-id.example";
const SITE = "https://railco.example";

async function keypair() {
  const k = await generateKeyPair("EdDSA", { crv: "Ed25519", extractable: true });
  const jwk = await exportJWK(k.publicKey);
  const kid = await calculateJwkThumbprint(jwk);
  return { ...k, jwk: { ...jwk, kid, alg: "EdDSA", use: "sig" }, kid };
}
const issuer = await keypair();
const wallet = await keypair();
const docs = { [ISSUER]: { v: "revoka.issuer/0.1", issuer: ISSUER, keys: { keys: [issuer.jwk] } } };
const fetchJson = async (url) => { const o = new URL(url).origin; if (!docs[o]) throw new Error("404"); return docs[o]; };

const INTENT = () => ({
  jti: crypto.randomUUID(), iss: "agent.revoka.demo", sub: "user-1", aud: SITE, action: "book",
  item: { from: "Northport", to: "Lakeside" }, limits: { maxPrice: 40, currency: "EUR", maxQuantity: 1 },
  confirmed: { by: "user", at: Math.floor(Date.now() / 1000) },
});

async function attested(w = wallet, intent = INTENT()) {
  const { jwk } = w;
  const lock = await signLock(intent, w.privateKey, w.kid, { jwk: { kty: jwk.kty, crv: jwk.crv, x: jwk.x } });
  const { token } = await attestLock(lock, { issuer: ISSUER, privateKey: issuer.privateKey, kid: issuer.kid, allowedAudiences: [SITE] });
  return { lock, token };
}
const opts = (extra = {}) => ({ expectedSite: SITE, trustedIssuers: [ISSUER], seenJti: new Set(), fetchJson, ...extra });

test("Revoka Check passes for a Lock vouched for by a trusted issuer", async () => {
  const { lock, token } = await attested();
  const r = await verifyAttestedLock(lock, token, opts());
  assert.equal(r.payload.aud, SITE);
  assert.equal(r.jkt, wallet.kid);
  assert.equal(r.issuer, ISSUER);
});

test("a Lock with no attestation, or from an untrusted issuer, is refused", async () => {
  const { lock, token } = await attested();
  await assert.rejects(verifyAttestedLock(lock, null, opts()), /no issuer attestation/);
  await assert.rejects(verifyAttestedLock(lock, token, opts({ trustedIssuers: ["https://other.example"] })), /not a trusted/);
});

test("a fake issuer (keys not on the official domain) is refused", async () => {
  const fake = await keypair();
  const lock = await signLock(INTENT(), wallet.privateKey, wallet.kid, { jwk: { kty: "OKP", crv: "Ed25519", x: wallet.jwk.x } });
  const { token } = await attestLock(lock, { issuer: ISSUER, privateKey: fake.privateKey, kid: fake.kid });
  await assert.rejects(verifyAttestedLock(lock, token, opts()), /does not publish key|not valid/);
});

test("an attestation reused for another Lock is refused", async () => {
  const a = await attested();
  const b = await attested();
  await assert.rejects(verifyAttestedLock(b.lock, a.token, opts()), /different Lock/);
});

test("a Lock re-signed by another wallet key is refused", async () => {
  const thief = await keypair();
  const { token } = await attested();
  const intent = INTENT();
  const lock = await signLock(intent, thief.privateKey, thief.kid, { jwk: { kty: "OKP", crv: "Ed25519", x: thief.jwk.x } });
  await assert.rejects(verifyAttestedLock(lock, token, opts()), /different Lock|different wallet/);
});

test("the issuer refuses to vouch for a site it does not serve", async () => {
  const lock = await signLock(INTENT(), wallet.privateKey, wallet.kid, { jwk: { kty: "OKP", crv: "Ed25519", x: wallet.jwk.x } });
  await assert.rejects(attestLock(lock, { issuer: ISSUER, privateKey: issuer.privateKey, kid: issuer.kid, allowedAudiences: ["https://hotel.example"] }), /does not vouch/);
});

test("a replayed Lock is refused", async () => {
  const { lock, token } = await attested();
  const seen = new Set();
  await verifyAttestedLock(lock, token, opts({ seenJti: seen }));
  await assert.rejects(verifyAttestedLock(lock, token, opts({ seenJti: seen })), /replay/);
});

test("resolveKeys refuses plain http and documents that name another origin", async () => {
  await assert.rejects(resolveKeys("http://revoka-id.example", { fetchJson }), /https/);
  await assert.rejects(resolveKeys("https://evil.example", { fetchJson: async () => docs[ISSUER] }), /names/);
});

test("freeze requests are signed by the wallet and expire quickly", async () => {
  const token = await signFreeze(true, wallet.privateKey, { kty: "OKP", crv: "Ed25519", x: wallet.jwk.x });
  const r = await verifyFreeze(token);
  assert.equal(r.jkt, wallet.kid);
  assert.equal(r.frozen, true);
  await assert.rejects(verifyFreeze(token, { now: Date.now() + 10 * 60 * 1000 }), /too old/);
});

test("isFrozen fails closed when the issuer cannot be reached", async () => {
  assert.equal(await isFrozen(ISSUER, "x", { fetchJson: async () => ({ frozen: false }) }), false);
  assert.equal(await isFrozen(ISSUER, "x", { fetchJson: async () => ({ frozen: true }) }), true);
  assert.equal(await isFrozen(ISSUER, "x", { fetchJson: async () => { throw new Error("down"); } }), true);
});

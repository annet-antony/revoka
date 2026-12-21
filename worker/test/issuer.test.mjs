import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPair, exportJWK, calculateJwkThumbprint } from "jose";
import { handleIssuer } from "../src/issuer.js";
import { signLock } from "../../packages/revoka-js/src/lock.js";
import { verifyAttestedLock } from "../../packages/revoka-js/src/check.js";
import { signFreeze, isFrozen } from "../../packages/revoka-js/src/freeze.js";

const ID = "https://revoka-id.example";
const SITE = "https://railco.example";

async function keypair() {
  const k = await generateKeyPair("EdDSA", { crv: "Ed25519", extractable: true });
  const pub = await exportJWK(k.publicKey);
  const kid = await calculateJwkThumbprint(pub);
  return { ...k, kid, pub: { kty: pub.kty, crv: pub.crv, x: pub.x }, priv: { ...(await exportJWK(k.privateKey)), kid, alg: "EdDSA", use: "sig" } };
}
const issuerKey = await keypair();
const wallet = await keypair();

function fakeKv() {
  const m = new Map();
  return { get: async (k) => m.get(k) ?? null, put: async (k, v) => void m.set(k, v) };
}
const makeEnv = () => ({ REVOKA_SIGNING_JWK: JSON.stringify(issuerKey.priv), ALLOWED_AUDIENCES: SITE, REVOKA_STATE: fakeKv() });
const call = (env, path, body) =>
  handleIssuer(new Request(ID + path, body ? { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } } : {}), env);
const fetchVia = (env) => async (url) => (await call(env, new URL(url).pathname)).json();

const lockFor = (aud = SITE) =>
  signLock({ jti: crypto.randomUUID(), iss: "wallet", sub: "user", aud, action: "book", item: {}, limits: { maxPrice: 40, currency: "EUR", maxQuantity: 1 }, confirmed: { by: "user", at: Math.floor(Date.now() / 1000) } },
    wallet.privateKey, wallet.kid, { jwk: wallet.pub });

test("publishes its public key, never the private part", async () => {
  const doc = await (await call(makeEnv(), "/.well-known/revoka.json")).json();
  assert.equal(doc.issuer, ID);
  assert.equal(doc.keys.keys[0].kid, issuerKey.kid);
  assert.equal(doc.keys.keys[0].d, undefined);
});

test("attests a Lock, and a site can then pass Revoka Check with the published key", async () => {
  const env = makeEnv();
  const lock = await lockFor();
  const res = await call(env, "/lock/attest", { lock });
  assert.equal(res.status, 200);
  const { attestation } = await res.json();
  const r = await verifyAttestedLock(lock, attestation, { expectedSite: SITE, trustedIssuers: [ID], seenJti: new Set(), fetchJson: fetchVia(env) });
  assert.equal(r.jkt, wallet.kid);
});

test("refuses Locks for sites it does not serve", async () => {
  const res = await call(makeEnv(), "/lock/attest", { lock: await lockFor("https://evil.example") });
  assert.equal(res.status, 400);
});

test("Freeze: only the wallet can freeze itself, and a frozen wallet gets no attestations", async () => {
  const env = makeEnv();
  assert.equal(await isFrozen(ID, wallet.kid, { fetchJson: fetchVia(env) }), false);
  const res = await call(env, "/freeze", { token: await signFreeze(true, wallet.privateKey, wallet.pub) });
  assert.equal(res.status, 200);
  assert.equal(await isFrozen(ID, wallet.kid, { fetchJson: fetchVia(env) }), true);
  assert.equal((await call(env, "/lock/attest", { lock: await lockFor() })).status, 423);
});

test("Freeze: an old request cannot be replayed to unfreeze", async () => {
  const env = makeEnv();
  const t0 = Date.now();
  const oldUnfreeze = await signFreeze(false, wallet.privateKey, wallet.pub, { now: t0 - 10000 });
  await call(env, "/freeze", { token: await signFreeze(true, wallet.privateKey, wallet.pub, { now: t0 }) });
  assert.equal((await call(env, "/freeze", { token: oldUnfreeze })).status, 409);
  assert.equal(await isFrozen(ID, wallet.kid, { fetchJson: fetchVia(env) }), true);
});

test("without its signing key, it says so instead of crashing", async () => {
  const res = await call({ REVOKA_STATE: fakeKv() }, "/.well-known/revoka.json");
  assert.equal(res.status, 503);
});

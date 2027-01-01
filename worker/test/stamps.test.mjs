import { test } from "node:test";
import assert from "node:assert/strict";
import { importJWK } from "jose";
import { fingerprintOf, verifyStamp, signStamp } from "../../packages/revoka-js/src/stamps.js";
import { handleIssuer } from "../src/issuer.js";
import { makeIssuer } from "./fake-issuer.mjs";

const ID = await makeIssuer();
const post = (fingerprint) => ID.http.post(`${ID.issuer}/stamps`, { fingerprint });
const doc = (await ID.http.get(`${ID.issuer}/.well-known/revoka.json`)).body;
const key = async (kid) => importJWK({ ...doc.keys.keys.find((k) => k.kid === kid), alg: "EdDSA" }, "EdDSA");
const options = { issuer: ID.issuer };

test("signs a record's fingerprint, and anyone can verify it with the published key", async () => {
  const fingerprint = await fingerprintOf('{"claim":"bag lost"}');
  const { body } = await post(`sha256:${fingerprint.toUpperCase()}`);
  assert.equal(body.first, true);
  assert.equal(body.fingerprint, fingerprint);
  assert.deepEqual(await verifyStamp(body.stamp, fingerprint, key, options), { fingerprint, at: body.at });
  assert.equal((await ID.http.get(`${ID.issuer}/stamps/${fingerprint}`)).body.stamp, body.stamp);
});

test("a changed record, another issuer or another key does not verify", async () => {
  const fingerprint = await fingerprintOf("original");
  const { stamp } = (await post(fingerprint)).body;
  await assert.rejects(verifyStamp(stamp, await fingerprintOf("edited"), key, options), /another record/);
  await assert.rejects(verifyStamp(stamp, fingerprint, key, { issuer: "https://evil.example" }));
  const other = await makeIssuer();
  const forged = (await other.http.post(`${other.issuer}/stamps`, { fingerprint })).body.stamp;
  await assert.rejects(verifyStamp(forged, fingerprint, () => key(doc.keys.keys[0].kid), options));
});

test("the first date stands, and the caller cannot choose one", async () => {
  const fingerprint = await fingerprintOf("dated once");
  const at = (time) => async () => (await handleIssuer(new Request(`${ID.issuer}/stamps`, { method: "POST", body: JSON.stringify({ fingerprint, at: 1, now: 1 }) }), ID.env, { now: () => time })).json();
  const first = await at(Date.parse("2027-01-02T10:00:00Z"))();
  const second = await at(Date.parse("2027-01-09T10:00:00Z"))();
  assert.equal(first.at, "2027-01-02T10:00:00.000Z");
  assert.deepEqual([second.at, second.first, second.stamp], [first.at, false, first.stamp]);
});

test("refuses anything that is not a SHA-256 fingerprint", async () => {
  for (const bad of ["", "abc123", "my whole record", "g".repeat(64), null, 5]) assert.equal((await post(bad)).status, 400);
  assert.equal((await ID.http.get(`${ID.issuer}/stamps/${"0".repeat(64)}`)).status, 404);
  assert.throws(() => signStamp({ fingerprint: "abc", issuer: ID.issuer }));
});

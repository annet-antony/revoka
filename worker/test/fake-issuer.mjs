// A real Revoka ID issuer (worker/src/issuer.js) running in memory, for site tests.
// Returns what a wallet and a site need: { issuer, http, fetchJson, env }.
import { generateKeyPair, exportJWK, calculateJwkThumbprint } from "jose";
import { handleIssuer } from "../src/issuer.js";

export async function makeIssuer({ origin = "https://revoka-id.example", audiences = [] } = {}) {
  const keys = await generateKeyPair("EdDSA", { crv: "Ed25519", extractable: true });
  const pub = await exportJWK(keys.publicKey);
  const kid = await calculateJwkThumbprint(pub);
  const store = new Map();
  const env = {
    ISSUER_ORIGIN: origin,
    REVOKA_SIGNING_JWK: JSON.stringify({ ...(await exportJWK(keys.privateKey)), kid, alg: "EdDSA", use: "sig" }),
    ALLOWED_AUDIENCES: audiences.join(","),
    REVOKA_STATE: { get: async (k) => store.get(k) ?? null, put: async (k, v) => void store.set(k, v) },
  };
  const send = async (url, init) => {
    const res = await handleIssuer(new Request(url, init), env);
    return { status: res.status, body: await res.json() };
  };
  const http = {
    get: (url) => send(url),
    post: (url, data) => send(url, { method: "POST", body: JSON.stringify(data), headers: { "Content-Type": "application/json" } }),
  };
  const fetchJson = async (url) => {
    const { status, body } = await send(url);
    if (status !== 200) throw new Error(`${url} answered ${status}`);
    return body;
  };
  return { issuer: origin, http, fetchJson, env };
}

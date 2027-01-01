// A real Revoka ID issuer (worker/src/issuer.js) running in memory, for site tests.
// Returns what a wallet and a site need: { issuer, http, fetchJson, env }.
import { generateKeyPair, exportJWK, calculateJwkThumbprint } from "jose";
import { LimitLedger } from "../src/limits.js";
import { handleIssuer } from "../src/issuer.js";

/** Durable Objects in memory: one LimitLedger per name, as on Cloudflare. */
export function fakeLedgers(env) {
  const made = new Map();
  return {
    idFromName: (name) => name,
    get(name) {
      if (!made.has(name)) {
        const data = new Map();
        const storage = {
          get: async (k) => structuredClone(data.get(k)),
          put: async (k, v) => void data.set(k, structuredClone(v)),
          deleteAll: async () => data.clear(),
        };
        made.set(name, new LimitLedger({ storage }, env));
      }
      return { fetch: (url, init) => made.get(name).fetch(new Request(url, init)) };
    },
  };
}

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
  env.LIMITS = fakeLedgers(env);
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

// Revoka ID: the issuer service behind Revoka Check and Revoka Freeze.
//
//   GET  /.well-known/revoka.json  public keys, read by every site (Revoka Check)
//   POST /lock/attest              { lock } -> { attestation }  vouch for a user-signed Lock
//   GET  /freeze/:jkt              { frozen } for a wallet key (sites ask before acting)
//   POST /freeze                   { token } signed by the wallet key itself
//   /limits...                     spending limits any site can check, see ./limits.js
//   /stamps...                     signed dates on other sites' records, see ./stamps.js
//   GET  /health
//
// The issuer never sees the user's private key and never signs a Lock itself: it only
// vouches that a Lock was signed by a wallet that is not frozen, for a site it serves.
// Specs: docs/spec-check.md, docs/spec-freeze.md
import { decodeProtectedHeader, calculateJwkThumbprint } from "jose";
import { attestLock, ISSUER_VERSION, WELL_KNOWN } from "../../packages/revoka-js/src/check.js";
import { verifyFreeze } from "../../packages/revoka-js/src/freeze.js";
import { askLedger, handleLimits } from "./limits.js";
import { handleStamps } from "./stamps.js";
import { signingKey } from "./signing-key.js";

export { LimitLedger } from "./limits.js";

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store",
};
const MAX_BODY = 20000;

const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
const fail = (status, error) => reply({ ok: false, error }, status);

function audiences(env) {
  return String(env.ALLOWED_AUDIENCES || "").split(",").map((s) => s.trim()).filter(Boolean);
}

async function readJson(request) {
  const text = await request.text();
  if (text.length > MAX_BODY) throw new Error("too-large");
  return JSON.parse(text);
}

/** A wallet's Freeze state. The ledger has every change since it was added, KV the older ones. */
async function frozenState(env, jkt) {
  if (env.LIMITS) {
    const { body } = await askLedger(env, `freeze:${jkt}`, "freezeGet", {}, 0);
    if (body.t) return body;
  }
  const raw = await env.REVOKA_STATE.get(`freeze:${jkt}`);
  return raw ? JSON.parse(raw) : { frozen: false, t: 0 };
}

export async function handleIssuer(request, env, { now = () => Date.now() } = {}) {
  const url = new URL(request.url);
  const origin = env.ISSUER_ORIGIN || url.origin;
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: JSON_HEADERS });

  if (url.pathname === "/health") return reply({ ok: true, service: "revoka-id" });

  let key;
  try {
    key = await signingKey(env);
  } catch {
    return fail(503, "Revoka ID is not set up yet: the signing key is missing.");
  }

  if (url.pathname === WELL_KNOWN && request.method === "GET") {
    return reply({ v: ISSUER_VERSION, issuer: origin, name: "Revoka ID (demo issuer)", keys: { keys: [key.publicJwk] }, audiences: audiences(env) });
  }

  if (url.pathname === "/lock/attest" && request.method === "POST") {
    if (env.ATTEST_LIMIT) {
      const { success } = await env.ATTEST_LIMIT.limit({ key: request.headers.get("CF-Connecting-IP") || "anon" });
      if (!success) return fail(429, "Too many requests. Wait a minute.");
    }
    let body;
    try {
      body = await readJson(request);
    } catch {
      return fail(400, "Send JSON like { \"lock\": \"...\" }.");
    }
    if (typeof body.lock !== "string") return fail(400, "Missing lock.");
    try {
      const { jwk } = decodeProtectedHeader(body.lock);
      const jkt = jwk ? await calculateJwkThumbprint(jwk) : null;
      if (jkt && (await frozenState(env, jkt)).frozen) return fail(423, "This wallet is frozen. Unfreeze it before signing new Locks.");
      const { token, attestation } = await attestLock(body.lock, {
        issuer: origin,
        privateKey: key.privateKey,
        kid: key.kid,
        allowedAudiences: audiences(env),
        now: now(),
      });
      return reply({ ok: true, attestation: token, expiresAt: attestation.exp });
    } catch (error) {
      return fail(400, `Revoka ID refused the Lock: ${error.message}`);
    }
  }

  const service = url.pathname.match(/^\/(limits|stamps)(\/|$)/)?.[1];
  if (service) {
    if (!env.LIMITS) return fail(503, "Revoka limits and stamps are not set up on this issuer.");
    if (env.ATTEST_LIMIT && request.method === "POST") {
      const { success } = await env.ATTEST_LIMIT.limit({ key: request.headers.get("CF-Connecting-IP") || "anon" });
      if (!success) return fail(429, "Too many requests. Wait a minute.");
    }
    try {
      const { status, body } = await (service === "limits" ? handleLimits : handleStamps)(request, url.pathname, env, {
        issuer: origin,
        now: now(),
        frozenState: (jkt) => frozenState(env, jkt),
        readJson: () => readJson(request),
      });
      return reply(body, status);
    } catch {
      return fail(400, "Send valid JSON.");
    }
  }

  const freezeMatch = url.pathname.match(/^\/freeze\/([A-Za-z0-9_-]{20,64})$/);
  if (freezeMatch && request.method === "GET") {
    const state = await frozenState(env, freezeMatch[1]);
    return reply({ jkt: freezeMatch[1], frozen: !!state.frozen, since: state.t ? new Date(state.t).toISOString() : null });
  }

  if (url.pathname === "/freeze" && request.method === "POST") {
    let body;
    try {
      body = await readJson(request);
    } catch {
      return fail(400, "Send JSON like { \"token\": \"...\" }.");
    }
    try {
      const { jkt, frozen, t } = await verifyFreeze(String(body.token || ""), { now: now() });
      const current = await frozenState(env, jkt);
      // Refuse an older request, so a captured "unfreeze" cannot be replayed later.
      if (t <= (current.t || 0)) return fail(409, "A newer freeze request was already recorded.");
      if (env.LIMITS) {
        const saved = await askLedger(env, `freeze:${jkt}`, "freezeSet", { frozen, t }, now());
        if (saved.status !== 200) return fail(saved.status, saved.body.error);
      }
      await env.REVOKA_STATE.put(`freeze:${jkt}`, JSON.stringify({ frozen, t }));
      return reply({ ok: true, jkt, frozen });
    } catch (error) {
      return fail(400, `Freeze request refused: ${error.message}`);
    }
  }

  return fail(404, "Not found.");
}

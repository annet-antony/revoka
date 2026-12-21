// Revoka Bonds: a site-signed promise that an action can be undone, and the
// closure certificate that settles it.
// Spec: docs/spec-bonds.md  Schemas: schemas/bond.schema.json, schemas/closure-certificate.schema.json
//
// A Bond is signed by the SITE (not the user, not the agent). It says: "this action
// can be undone this way, on these terms, until this time". Whoever holds the Bond can
// later ask the site to keep that promise, and the site answers with a signed closure
// certificate. Undo itself must only run after the user confirms (the site's job).

import { CompactSign, compactVerify } from "jose";
import { canonicalJson } from "./receipts.js";

export const BOND_VERSION = "revoka.bond/0.1";
export const CLOSURE_VERSION = "revoka.closure/0.1";
export const BOND_TYPE = "revoka-bond+jws";
export const CLOSURE_TYPE = "revoka-closure+jws";
export const CLOSURE_OUTCOMES = ["undone", "expired", "kept"];

const enc = new TextEncoder();
const dec = new TextDecoder();
const nowSeconds = () => Math.floor(Date.now() / 1000);

function sign(payload, privateKey, kid, typ) {
  return new CompactSign(enc.encode(canonicalJson(payload)))
    .setProtectedHeader({ alg: "EdDSA", typ, kid })
    .sign(privateKey);
}

async function open(jws, getPublicKey, typ) {
  if (typeof jws !== "string" || jws.split(".").length !== 3) throw new Error("Not a signed Revoka document.");
  const { payload, protectedHeader } = await compactVerify(jws, async (header) => {
    if (header.alg !== "EdDSA") throw new Error(`Algorithm ${header.alg} is not allowed.`);
    if (header.typ !== typ) throw new Error(`Expected a ${typ}, got ${header.typ || "no type"}.`);
    return getPublicKey(header.kid);
  });
  return { payload: JSON.parse(dec.decode(payload)), header: protectedHeader };
}

/**
 * Sign a Bond. bond needs: bondId, site, action {type, ref}, undo {method, endpoint,
 * refundCents, currency}, validUntil (unix seconds). intentJti links it to the Revoka
 * Lock the agent used (null when the user booked on the page).
 * :return: { token, bond }
 */
export async function issueBond(bond, sitePrivateKey, kid, { now = nowSeconds() } = {}) {
  for (const field of ["bondId", "site", "action", "undo", "validUntil"]) {
    if (bond?.[field] === undefined || bond[field] === null) throw new Error(`A Bond needs "${field}".`);
  }
  if (!bond.undo.method || !bond.undo.endpoint) throw new Error("A Bond's undo needs a method and an endpoint.");
  if (!Number.isInteger(bond.validUntil) || bond.validUntil <= now) throw new Error("A Bond must be valid for some time in the future.");
  const full = {
    v: BOND_VERSION,
    intentJti: null,
    ...bond,
    undo: { ...bond.undo, requiresUserConfirmation: true },
    issuedAt: now,
  };
  return { token: await sign(full, sitePrivateKey, kid, BOND_TYPE), bond: full };
}

/**
 * Check a Bond's signature and contents.
 * getSitePublicKey(kid) returns the SITE's public key (never the user's).
 * :return: { ok: true, bond, open: boolean } or { ok: false, reason }
 */
export async function verifyBond(token, getSitePublicKey, { expectedSite, now = nowSeconds() } = {}) {
  let bond;
  try {
    ({ payload: bond } = await open(token, getSitePublicKey, BOND_TYPE));
  } catch (error) {
    return { ok: false, reason: `Bond signature check failed: ${error.message}` };
  }
  if (bond.v !== BOND_VERSION) return { ok: false, reason: `Unknown Bond version ${bond.v}.` };
  if (expectedSite && bond.site !== expectedSite) return { ok: false, reason: `This Bond belongs to ${bond.site}, not ${expectedSite}.` };
  if (bond.undo?.requiresUserConfirmation !== true) return { ok: false, reason: "A Bond must require the user's confirmation to undo." };
  return { ok: true, bond, open: now <= bond.validUntil };
}

/**
 * Settle a Bond with a signed closure certificate.
 * outcome: "undone" (the action was reversed), "expired" (too late), "kept" (the user
 * chose to keep it). "undone" is refused after validUntil: a late undo breaks the promise.
 * :return: { token, certificate }
 */
export async function closeBond(bond, { outcome, refundCents = 0, receiptHash = null }, sitePrivateKey, kid, { now = nowSeconds() } = {}) {
  if (!CLOSURE_OUTCOMES.includes(outcome)) throw new Error(`Outcome must be one of ${CLOSURE_OUTCOMES.join(", ")}.`);
  if (outcome === "undone" && now > bond.validUntil) throw new Error("This Bond has expired, so it can no longer be undone.");
  if (!Number.isInteger(refundCents) || refundCents < 0) throw new Error("refundCents must be a whole number, 0 or more.");
  const certificate = {
    v: CLOSURE_VERSION,
    bondId: bond.bondId,
    site: bond.site,
    outcome,
    refundCents,
    currency: bond.undo?.currency || null,
    receiptHash,
    closedAt: now,
  };
  return { token: await sign(certificate, sitePrivateKey, kid, CLOSURE_TYPE), certificate };
}

/**
 * Check a closure certificate, and that it settles the given Bond.
 * :return: { ok: true, certificate } or { ok: false, reason }
 */
export async function verifyClosure(token, getSitePublicKey, { bond } = {}) {
  let certificate;
  try {
    ({ payload: certificate } = await open(token, getSitePublicKey, CLOSURE_TYPE));
  } catch (error) {
    return { ok: false, reason: `Closure certificate signature check failed: ${error.message}` };
  }
  if (certificate.v !== CLOSURE_VERSION) return { ok: false, reason: `Unknown closure version ${certificate.v}.` };
  if (bond && (certificate.bondId !== bond.bondId || certificate.site !== bond.site)) {
    return { ok: false, reason: "This certificate is for a different Bond." };
  }
  return { ok: true, certificate };
}

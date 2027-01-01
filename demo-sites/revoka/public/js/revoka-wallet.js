// Revoka demo wallet: the USER's side of Revoka, running in this tab.
//
// It holds the user's signing key and turns an intent the user confirmed into a signed
// Revoka Lock. Revoka ID (the issuer) then vouches for the Lock, and sites check that
// attestation against the keys Revoka ID publishes on its official domain (Revoka Check).
// The same key signs Revoka Freeze requests, so only this user can freeze or unfreeze it.
//
// The private key is created non-extractable and kept in this site's IndexedDB, so it
// survives a reload (and a Freeze stays meaningful) but can never be read out.
import { generateKeyPair, calculateJwkThumbprint, exportJWK, signLock, signFreeze } from "../vendor/revoka-core.js";
import { REVOKA_ISSUER } from "./revoka-config.js";

const DB = "revoka-wallet";
const STORE = "keys";

/** Default HTTP for the browser: JSON in, { status, body } out. Never throws. */
const browserHttp = {
  async get(url) {
    try {
      const res = await fetch(url, { headers: { Accept: "application/json" } });
      return { status: res.status, body: await res.json().catch(() => ({})) };
    } catch {
      return { status: 0, body: { error: "Revoka ID cannot be reached." } };
    }
  },
  async post(url, data) {
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
      return { status: res.status, body: await res.json().catch(() => ({})) };
    } catch {
      return { status: 0, body: { error: "Revoka ID cannot be reached." } };
    }
  },
};

function idb(op) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(STORE, "readwrite");
      const req = op(tx.objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    };
  });
}

export class RevokaWallet {
  /** Who the Locks say asked for them: the demo agent's domain. */
  static ISSUER = "agent.revoka.demo";

  /**
   * issuer: the Revoka ID origin. http: { get, post } (inject in tests).
   * persist: keep the key in IndexedDB (browser only).
   */
  constructor({ issuer = REVOKA_ISSUER, http = browserHttp, persist = typeof indexedDB !== "undefined" } = {}) {
    this.issuer = issuer;
    this.http = http;
    this.persist = persist;
    this.ready = null;
    this.kid = null;
    this.jwk = null;
    this.publicKey = null;
    this.privateKey = null;
    /** Last known Freeze state of this key (null = not asked yet). */
    this.frozen = null;
    /** Locks issued in this tab, by jti: { token, attestation, payload }. */
    this.locks = new Map();
    /** A random pseudonymous id for this visitor (no name, no email). */
    this.sub = `user-${crypto.randomUUID().slice(0, 8)}`;
  }

  /** Load the key, or make it once. The private key is not extractable. */
  init() {
    if (!this.ready) {
      this.ready = (async () => {
        let keys = null;
        if (this.persist) {
          keys = await idb((s) => s.get("main")).catch(() => null);
        }
        if (!keys) {
          keys = await generateKeyPair("EdDSA", { crv: "Ed25519", extractable: false });
          if (this.persist) {
            await idb((s) => s.put({ publicKey: keys.publicKey, privateKey: keys.privateKey }, "main")).catch(() => {});
          }
        }
        this.publicKey = keys.publicKey;
        this.privateKey = keys.privateKey;
        const { kty, crv, x } = await exportJWK(this.publicKey);
        this.jwk = { kty, crv, x };
        this.kid = await calculateJwkThumbprint(this.jwk);
      })();
    }
    return this.ready;
  }

  /**
   * Sign an intent the user has ALREADY confirmed (the confirmation dialog runs before
   * this), then ask Revoka ID to vouch for it. Returns { ok, lockId, ... } for the agent.
   */
  async issueLock({ site, action, item, maxPrice, currency, maxQuantity, lifetimeSeconds = 600 }) {
    await this.init();
    const now = Date.now();
    const intent = {
      jti: crypto.randomUUID(),
      iss: RevokaWallet.ISSUER,
      sub: this.sub,
      aud: site,
      action,
      item,
      limits: { maxPrice, currency, maxQuantity },
      confirmed: { by: "user", at: Math.floor(now / 1000) },
    };
    const token = await signLock(intent, this.privateKey, this.kid, { lifetimeSeconds, now, jwk: this.jwk });
    const res = await this.http.post(`${this.issuer}/lock/attest`, { lock: token });
    if (res.status === 423) {
      this.frozen = true;
      return { ok: false, field: "lockId", reason: "The visitor's Revoka wallet is frozen, so no new Lock can be signed. Only the visitor can unfreeze it on the page." };
    }
    if (res.status !== 200 || !res.body?.attestation) {
      return { ok: false, field: "lockId", reason: `Revoka ID did not vouch for the Lock: ${res.body?.error || "no answer"}. Nothing was signed.` };
    }
    const payload = { ...intent, iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + lifetimeSeconds };
    this.locks.set(intent.jti, { token, attestation: res.body.attestation, payload });
    return {
      ok: true,
      lockId: intent.jti,
      action,
      item,
      limits: intent.limits,
      expiresAt: new Date(payload.exp * 1000).toISOString(),
      vouchedBy: this.issuer,
    };
  }

  /** Ask Revoka ID whether this wallet is frozen. */
  async freezeStatus() {
    await this.init();
    const res = await this.http.get(`${this.issuer}/freeze/${this.kid}`);
    this.frozen = res.status === 200 ? !!res.body.frozen : null;
    return this.frozen;
  }

  /** Freeze (true) or unfreeze (false) every agent action made with this wallet. */
  async setFrozen(frozen) {
    await this.init();
    const token = await signFreeze(frozen, this.privateKey, this.jwk);
    const res = await this.http.post(`${this.issuer}/freeze`, { token });
    if (res.status !== 200) {
      return { ok: false, reason: res.body?.error || "Revoka ID cannot be reached." };
    }
    this.frozen = !!res.body.frozen;
    return { ok: true, frozen: this.frozen };
  }

  /** The user's key for signing receipts: { privateKey, kid }. */
  async signer() {
    await this.init();
    return { privateKey: this.privateKey, kid: this.kid };
  }

  /** The user's public key, for checking the receipts they signed. */
  publicKeyFor(kid) {
    if (kid !== this.kid) {
      throw new Error(`Unknown signing key ${kid}.`);
    }
    return this.publicKey;
  }

  /** The Lock for an id, or null. */
  getLock(lockId) {
    return this.locks.get(lockId) || null;
  }
}

/** The one wallet of this tab. */
export const wallet = new RevokaWallet();

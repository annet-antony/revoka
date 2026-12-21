// Revoka demo wallet: the USER's side of Revoka, running in this tab.
//
// It holds the user's signing key and turns an intent the user confirmed into a signed
// Revoka Lock. In Phase 2 the key moves to the Revoka Worker, and sites fetch the public
// key from the agent's official domain (Revoka Check). For now the site trusts this
// wallet's public key directly, through publicKeyFor().
import { generateKeyPair, calculateJwkThumbprint, exportJWK, signLock } from "../vendor/revoka-core.js";

export class RevokaWallet {
  /** Who the Locks say asked for them: the demo agent's domain. */
  static ISSUER = "agent.revoka.demo";

  constructor() {
    this.ready = null;
    this.kid = null;
    this.publicKey = null;
    this.privateKey = null;
    /** Locks issued in this tab, by jti: { token, payload }. */
    this.locks = new Map();
    /** A random pseudonymous id for this visitor (no name, no email). */
    this.sub = `user-${crypto.randomUUID().slice(0, 8)}`;
  }

  /** Make the keypair once. The private key is not extractable: it never leaves this tab. */
  init() {
    if (!this.ready) {
      this.ready = (async () => {
        const keys = await generateKeyPair("EdDSA", { crv: "Ed25519", extractable: false });
        this.publicKey = keys.publicKey;
        this.privateKey = keys.privateKey;
        this.kid = await calculateJwkThumbprint(await exportJWK(this.publicKey));
      })();
    }
    return this.ready;
  }

  /** The key a site uses to check a Lock. Throws for a key it doesn't know. */
  publicKeyFor(kid) {
    if (kid !== this.kid) {
      throw new Error(`Unknown signing key ${kid}.`);
    }
    return this.publicKey;
  }

  /**
   * Sign an intent the user has ALREADY confirmed (the confirmation dialog runs before
   * this). Returns { ok, lockId, ... } for the agent.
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
    const token = await signLock(intent, this.privateKey, this.kid, { lifetimeSeconds, now });
    const payload = { ...intent, iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + lifetimeSeconds };
    this.locks.set(intent.jti, { token, payload });
    return {
      ok: true,
      lockId: intent.jti,
      action,
      item,
      limits: intent.limits,
      expiresAt: new Date(payload.exp * 1000).toISOString(),
    };
  }

  /** The Lock for an id, or null. */
  /** The user's key for signing receipts: { privateKey, kid }. */
  async signer() {
    await this.init();
    return { privateKey: this.privateKey, kid: this.kid };
  }

  getLock(lockId) {
    return this.locks.get(lockId) || null;
  }
}

/** The one wallet of this tab. */
export const wallet = new RevokaWallet();

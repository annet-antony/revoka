// Talks to Revoka ID about spending limits and record stamps. The page, the shared reads and the signing
// window all use this class, so they follow the same rules. It never touches the page.
import { signLock, verifyChain, importJWK, WELL_KNOWN, verifyStamp, cleanFingerprint } from "../vendor/revoka-core.js";
import { HOME, NETWORK_URL } from "./revoka-config.js";
import { RevokaWallet } from "./revoka-wallet.js";

export class LimitsClient {
  static MAX_TOTAL = 10000;
  static MAX_PURCHASES = 20;
  /** How long a limit may last, in minutes. The visitor sees it before signing. */
  static LIFETIMES = { 15: "15 minutes", 60: "1 hour", 1440: "24 hours" };

  static STAMP_PROVES = "A record with this fingerprint existed by this time. It does not prove that its contents are true, or who wrote it.";

  constructor({ wallet = new RevokaWallet() } = {}) {
    this.wallet = wallet;
    this.http = wallet.http;
    this.issuer = wallet.issuer;
  }

  /** Check the terms of a new limit. :return: { ok, terms } or { ok: false, reason } */
  static checkTerms({ maxTotal, currency, maxPurchases = 1, minutes = 15 } = {}) {
    if (typeof maxTotal !== "number" || !(maxTotal > 0) || maxTotal > LimitsClient.MAX_TOTAL || Math.abs(Math.round(maxTotal * 100) - maxTotal * 100) > 1e-4) {
      return { ok: false, field: "maxTotal", reason: `Give a total above 0 and up to ${LimitsClient.MAX_TOTAL}, with at most two decimals.` };
    }
    if (!/^[A-Z]{3}$/.test(currency || "")) {
      return { ok: false, field: "currency", reason: "Give the currency as a 3-letter code, such as EUR." };
    }
    if (!Number.isInteger(maxPurchases) || maxPurchases < 1 || maxPurchases > LimitsClient.MAX_PURCHASES) {
      return { ok: false, field: "maxPurchases", reason: `Give the number of purchases, 1 to ${LimitsClient.MAX_PURCHASES}.` };
    }
    if (!Object.hasOwn(LimitsClient.LIFETIMES, minutes)) {
      return { ok: false, field: "minutes", reason: "A limit lasts 15 minutes, 60 minutes (1 hour) or 1440 minutes (24 hours)." };
    }
    return { ok: true, terms: { maxTotal, currency, maxPurchases, minutes } };
  }

  /** The terms in words, for the dialog and the signing window. */
  static describe(terms) {
    return {
      "Most in total": `${terms.maxTotal.toFixed(2)} ${terms.currency}`,
      "Most purchases": String(terms.maxPurchases),
      "Lasts": LimitsClient.LIFETIMES[terms.minutes],
    };
  }

  /**
   * Sign a limit the visitor has ALREADY approved and store it with Revoka ID.
   * askedBy: the origin of the site whose assistant asked, for the visitor's receipts.
   */
  async setLimit(args, askedBy) {
    const check = LimitsClient.checkTerms(args);
    if (!check.ok) return check;
    const { maxTotal, currency, maxPurchases, minutes } = check.terms;
    await this.wallet.init();
    const { privateKey, kid } = this.wallet;
    const now = Date.now();
    const lock = await signLock({
      jti: crypto.randomUUID(),
      iss: RevokaWallet.ISSUER,
      sub: this.wallet.sub,
      aud: this.issuer,
      action: "spend",
      item: { askedBy },
      limits: { maxPrice: maxTotal, currency, maxQuantity: maxPurchases },
      confirmed: { by: "user", at: Math.floor(now / 1000) },
    }, privateKey, kid, { lifetimeSeconds: minutes * 60, now, jwk: this.wallet.jwk });
    return LimitsClient.answer(await this.http.post(`${this.issuer}/limits`, { lock }));
  }

  /** Would this purchase fit? Spends nothing. */
  async check({ code, total, currency }, site) {
    return LimitsClient.answer(await this.http.post(this.url(code, "check"), { total, currency, site }));
  }

  /** The limit's receipts, and whether the whole log is intact. */
  async receipts(code) {
    const res = LimitsClient.answer(await this.http.get(this.url(code, "receipts")));
    if (!res.ok) return res;
    const verified = await verifyChain(res.receipts, await this.publishedKeys());
    return { ok: true, code: res.code, intact: verified.ok, problem: verified.reason, entries: res.receipts };
  }

  /** Sign the date on a record, from its fingerprint. The first date for a record stands. */
  signRecord(fingerprint) {
    return this.stamp(fingerprint, (clean) => this.http.post(`${this.issuer}/stamps`, { fingerprint: clean }));
  }

  /** Was a record with this fingerprint signed, and when? */
  checkRecord(fingerprint) {
    return this.stamp(fingerprint, (clean) => this.http.get(`${this.issuer}/stamps/${clean}`));
  }

  async stamp(fingerprint, send) {
    const clean = cleanFingerprint(fingerprint);
    if (!clean) return { ok: false, reason: "Give the record's SHA-256 fingerprint: 64 hex digits. Never send the record itself." };
    const { body } = await send(clean);
    if (!body?.ok) return { ok: false, reason: body?.error || "Revoka ID cannot be reached. Nothing was signed." };
    try {
      const { at } = await verifyStamp(body.stamp, clean, await this.publishedKeys(), { issuer: this.issuer });
      return { ok: true, fingerprint: clean, signedAt: at, proves: LimitsClient.STAMP_PROVES, checkAt: `${this.issuer}/stamps/${clean}`, stamp: body.stamp };
    } catch (error) {
      return { ok: false, reason: `Revoka ID's answer did not verify: ${error.message}` };
    }
  }

  /** :return: a lookup from key id to the public key that Revoka ID publishes. */
  async publishedKeys() {
    const published = await this.http.get(`${this.issuer}${WELL_KNOWN}`);
    const keys = published.body?.keys?.keys || [];
    return async (kid) => {
      const jwk = keys.find((k) => k.kid === kid);
      if (!jwk) throw new Error("Revoka ID does not publish this key");
      return importJWK({ ...jwk, alg: "EdDSA" }, "EdDSA");
    };
  }

  url(code, op) {
    return `${this.issuer}/limits/${encodeURIComponent(String(code).trim().toUpperCase())}/${op}`;
  }

  static answer({ body }) {
    return body?.ok ? body : { ok: false, reason: body?.error || "Revoka ID cannot be reached. Buy nothing until it answers." };
  }

  /** Receipts as an agent reads them: short, without the signatures. */
  static forAgent(result) {
    if (!result.ok) return result;
    if (result.stamp) {
      const { stamp, ...facts } = result;
      return facts; // checkAt serves the signature; a model would only miscopy it
    }
    const { entries, ...rest } = result;
    return { ...rest, total: entries.length, latest: entries.slice(-10).map(({ receipt: r }) => ({ at: new Date(r.at * 1000).toISOString(), event: r.event, ...r.data })) };
  }

  /** What Revoka does and what a calling site must do itself. */
  static facts() {
    return {
      ok: true,
      page: HOME,
      networkUrl: NETWORK_URL,
      partners: [{ name: "Agent Customs", link: "https://montbaga.github.io/agent-customs/", note: "Another team's site. It inspects agent sites before you use them." }],
      needs: "Only amounts, a currency and a limit code, or a record's fingerprint. Never names, emails or card details.",
      howToAdd: [
        "Add networkUrl to your agent's tools, its origin to allowed_peers, and a name for it in link_labels.",
        "Tell your agent to ask Revoka before it buys.",
        `To stop a tricked agent too, call spend() from ${HOME}revoka-guard.js in the code that makes the purchase.`,
      ],
      limits: { maxTotal: LimitsClient.MAX_TOTAL, maxPurchases: LimitsClient.MAX_PURCHASES, minutes: Object.keys(LimitsClient.LIFETIMES).map(Number) },
      worksForAnySite: {
        signedLimit: "The visitor signs it in Revoka's own window. One limit can cover purchases on several sites.",
        check: "Any agent can ask whether a purchase fits. It is advice until the site's own code enforces it.",
        signedRecord: "Send the SHA-256 fingerprint of your own record. Revoka signs and dates it, and anyone can check it later. It proves when the record existed, not that its contents are true.",
        receipts: "Every limit, check and recorded purchase is signed and linked to the one before, so an edit shows.",
      },
      needsTheSite: {
        enforcement: "A site must call spend() in its purchase code. Otherwise a tricked agent could skip the check.",
        freeze: "The visitor freezes their wallet on Revoka's page. It then blocks every check and spend, on every site that asks Revoka.",
        undo: "Only the seller can refund or cancel. A seller offers it by signing a Revoka Bond with revoka-core, as RailCo and Lumenlake Hotel do.",
      },
    };
  }
}

// revoka-mcp tools. createRevokaServer() builds an MCP server that gives any agent
// Revoka's safety tools. Its one rule: nothing that grants authority (a Lock, an
// unfreeze) happens without the USER confirming through the client (MCP elicitation).
// An agent that was tricked by a web page cannot confirm for the user.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { importJWK } from "jose";
import { signLock, withinLock, verifyAttestedLock, signFreeze, isFrozen, verifyChain, verifyBond, verifyClosure } from "revoka-core";

export const DEFAULT_ISSUER = "https://revoka-id.revokaopenagent.workers.dev";
const MAX_MINUTES = 15;

const text = (value) => ({
  content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }],
  structuredContent: typeof value === "string" ? undefined : value,
});
const refuse = (reason) => ({ content: [{ type: "text", text: reason }], isError: true });

/** Default HTTP: JSON in, { status, body } out. */
const defaultHttp = {
  async get(url) {
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  },
  async post(url, data) {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  },
};

async function keyFromJwk(jwk) {
  return importJWK({ ...jwk, alg: "EdDSA" }, "EdDSA");
}

/**
 * wallet: { jwk, kid, privateKey } (see wallet.js). issuer: the Revoka ID origin.
 * http and fetchJson can be injected for tests.
 */
export function createRevokaServer({ wallet, issuer = DEFAULT_ISSUER, http = defaultHttp, fetchJson } = {}) {
  const server = new McpServer({ name: "revoka-mcp", version: "0.1.0" });
  const getJson = fetchJson || (async (url) => {
    const { status, body } = await http.get(url);
    if (status !== 200) throw new Error(`${url} answered ${status}`);
    return body;
  });

  /** Ask the USER, through the client, to confirm. Returns true only on an explicit yes. */
  async function userConfirms(message) {
    const caps = server.server.getClientCapabilities();
    if (!caps?.elicitation) {
      throw new Error("This client cannot ask the user to confirm (no MCP elicitation), so Revoka will not do it. Nothing was signed.");
    }
    const answer = await server.server.elicitInput({
      message,
      requestedSchema: {
        type: "object",
        properties: { confirm: { type: "boolean", title: "I confirm", description: "Tick to allow exactly this." } },
        required: ["confirm"],
      },
    });
    return answer.action === "accept" && answer.content?.confirm === true;
  }

  server.registerTool("revoka_wallet", {
    title: "Revoka wallet",
    description: "Show this user's Revoka wallet: its public key id, its issuer and whether it is frozen. Changes nothing.",
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async () => {
    const frozen = await isFrozen(issuer, wallet.kid, { fetchJson: getJson });
    return text({ kid: wallet.kid, publicKey: wallet.jwk, issuer, frozen });
  });

  server.registerTool("revoka_request_lock", {
    title: "Request a Revoka Lock",
    description:
      "Ask the user to sign a Revoka Lock: the most an agent may do on one site (action, item, total price, quantity) for a few minutes. " +
      "The user sees the limits and must confirm in their client; the agent cannot confirm for them. Returns the signed Lock and the issuer's attestation, to give to the site.",
    inputSchema: {
      site: z.string().url().describe("The site's origin, like https://shop.example"),
      action: z.string().min(1).max(40).describe("What the agent may do, like book or buy"),
      item: z.record(z.string(), z.string()).describe("What exactly, like { from: 'Northport', to: 'Lakeside', date: '2027-01-08' }"),
      maxPrice: z.number().positive().describe("The most the user will pay in total"),
      currency: z.string().length(3).describe("ISO currency code, like EUR"),
      maxQuantity: z.number().int().positive().max(100),
      minutes: z.number().int().min(1).max(MAX_MINUTES).default(10),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  }, async ({ site, action, item, maxPrice, currency, maxQuantity, minutes }) => {
    const origin = new URL(site).origin;
    const what = Object.entries(item).map(([k, v]) => `${k}: ${v}`).join(", ");
    let ok;
    try {
      ok = await userConfirms(
        `Allow an agent to ${action} on ${origin}: ${what}. At most ${maxQuantity}, at most ${maxPrice} ${currency} in total, for ${minutes} minutes, once.`,
      );
    } catch (error) {
      return refuse(error.message);
    }
    if (!ok) return refuse("The user did not confirm. No Lock was signed. Do not try again unless the user asks.");
    const now = Date.now();
    const intent = {
      jti: crypto.randomUUID(), iss: "revoka-mcp", sub: `user-${wallet.kid.slice(0, 8)}`, aud: origin, action, item,
      limits: { maxPrice, currency, maxQuantity }, confirmed: { by: "user", at: Math.floor(now / 1000) },
    };
    const lock = await signLock(intent, wallet.privateKey, wallet.kid, { lifetimeSeconds: minutes * 60, now, jwk: wallet.jwk });
    const res = await http.post(`${issuer}/lock/attest`, { lock });
    if (res.status !== 200 || !res.body?.attestation) {
      return refuse(`Revoka ID did not vouch for the Lock: ${res.body?.error || res.status}. Give the site nothing.`);
    }
    return text({ lockId: intent.jti, lock, attestation: res.body.attestation, limits: intent.limits, expiresAt: new Date(now + minutes * 60000).toISOString() });
  });

  server.registerTool("revoka_check_lock", {
    title: "Run Revoka Check",
    description:
      "For a site or an agent: check a Lock and its attestation (trusted issuer, keys from the issuer's own domain, right site, right Lock, not expired, not frozen), " +
      "and optionally whether an action fits inside its limits. Changes nothing.",
    inputSchema: {
      lock: z.string(),
      attestation: z.string(),
      site: z.string().url().describe("The site that would act (the Lock's audience)"),
      trustedIssuers: z.array(z.string().url()).optional().describe(`Defaults to [${DEFAULT_ISSUER}]`),
      action: z.object({ type: z.string(), price: z.number(), currency: z.string(), quantity: z.number() }).optional(),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ lock, attestation, site, trustedIssuers, action }) => {
    try {
      const checked = await verifyAttestedLock(lock, attestation, {
        expectedSite: new URL(site).origin,
        trustedIssuers: trustedIssuers || [issuer],
        seenJti: new Set(),
        fetchJson: getJson,
      });
      if (await isFrozen(checked.issuer, checked.jkt, { fetchJson: getJson })) {
        return text({ ok: false, reason: "The user froze this wallet. Do nothing." });
      }
      const fit = action ? withinLock(checked.payload, action) : { ok: true };
      return text({ ok: fit.ok, reason: fit.reason, issuer: checked.issuer, wallet: checked.jkt, lock: checked.payload });
    } catch (error) {
      return text({ ok: false, reason: error.message });
    }
  });

  server.registerTool("revoka_freeze", {
    title: "Freeze or unfreeze",
    description:
      "Freeze this user's wallet: every Revoka site then refuses agent actions signed with it, even with Locks signed before. " +
      "Freezing is immediate. Unfreezing asks the user to confirm.",
    inputSchema: { frozen: z.boolean() },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  }, async ({ frozen }) => {
    if (!frozen) {
      let ok;
      try {
        ok = await userConfirms("Unfreeze your Revoka wallet? Agents can act again inside the Locks you sign.");
      } catch (error) {
        return refuse(error.message);
      }
      if (!ok) return refuse("The user did not confirm. The wallet stays frozen.");
    }
    const res = await http.post(`${issuer}/freeze`, { token: await signFreeze(frozen, wallet.privateKey, wallet.jwk) });
    if (res.status !== 200) return refuse(`Revoka ID refused: ${res.body?.error || res.status}`);
    return text({ frozen: res.body.frozen, wallet: wallet.kid });
  });

  server.registerTool("revoka_verify_receipts", {
    title: "Verify Revoka Receipts",
    description: "Check a Revoka receipt chain: order, hash links and every signature. Says which receipt was changed, if any. Changes nothing.",
    inputSchema: {
      chain: z.array(z.object({ receipt: z.record(z.string(), z.any()), sig: z.string() })),
      publicKeys: z.array(z.record(z.string(), z.any())).describe("Public JWKs of the signers, each with its kid"),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ chain, publicKeys }) => {
    const keys = new Map(publicKeys.map((k) => [k.kid, k]));
    const result = await verifyChain(chain, async (kid) => {
      if (!keys.has(kid)) throw new Error(`unknown signer ${kid}`);
      return keyFromJwk(keys.get(kid));
    });
    return text(result);
  });

  server.registerTool("revoka_verify_bond", {
    title: "Verify a Revoka Bond",
    description: "Check a site's signed undo promise (Bond) and, if given, its closure certificate. Changes nothing.",
    inputSchema: {
      bond: z.string(),
      site: z.string().url(),
      sitePublicKey: z.record(z.string(), z.any()).describe("The site's public JWK"),
      closure: z.string().optional(),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ bond, site, sitePublicKey, closure }) => {
    const key = await keyFromJwk(sitePublicKey);
    const checked = await verifyBond(bond, async () => key, { expectedSite: new URL(site).origin });
    if (!checked.ok || !closure) return text(checked);
    return text({ ...checked, closure: await verifyClosure(closure, async () => key, { bond: checked.bond }) });
  });

  return server;
}

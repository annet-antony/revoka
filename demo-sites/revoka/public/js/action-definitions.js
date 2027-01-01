// The names, descriptions and inputs of Revoka's actions. The page (site-actions.js) and
// the bridge for other sites (bridge/bridge-actions.js) register the same ones, because a
// caller's runtime matches them by name.
import { LimitsClient } from "./limits-client.js";

const code = { type: "string", minLength: 17, maxLength: 17, description: "The limit's code, such as RV-7K2Q-M4XD-9TBA, exactly as given." };
const currency = { type: "string", minLength: 3, maxLength: 3, description: "3-letter currency code in capitals, such as EUR." };
const fingerprint = { type: "string", minLength: 64, maxLength: 71, description: "The record's SHA-256 fingerprint, 64 hex digits, exactly as given. Never the record itself." };
const object = (properties, required = Object.keys(properties)) => ({ type: "object", additionalProperties: false, required, properties });

export const ACTIONS = {
  facts: {
    name: "get_revoka_facts",
    description: "Read what Revoka does, how another site adds it, what works for any site and what needs the site's own code (enforcement, Freeze, undo), with links. Changes nothing.",
    effect: "read",
    inputSchema: object({}),
  },
  setLimit: {
    name: "set_limit",
    description: "Ask the visitor to sign a spending limit, only when they asked for one. They see it on Revoka's own screen and sign or decline there. Returns the limit's code, which any site can check, or ok false with a reason. Never guess the total.",
    effect: "irreversible",
    inputSchema: object({
      maxTotal: { type: "number", minimum: 0.01, maximum: LimitsClient.MAX_TOTAL, description: "Most that may be spent in total." },
      currency,
      maxPurchases: { type: "integer", minimum: 1, maximum: LimitsClient.MAX_PURCHASES, description: "Most purchases. 1 when not given." },
      minutes: { type: "integer", enum: Object.keys(LimitsClient.LIFETIMES).map(Number), description: "How long it lasts: 15 (also when not given), 60 or 1440 (24 hours)." },
    }, ["maxTotal", "currency", "maxPurchases"]),
  },
  check: {
    name: "check_purchase",
    description: "Check one purchase against a signed limit before buying. Returns verdict ALLOW or BLOCK, the reasons and what is left. Spends nothing. The check is written in the limit's receipts.",
    effect: "read",
    inputSchema: object({
      code,
      total: { type: "number", minimum: 0, description: "The purchase's full price, with fees." },
      currency,
    }),
  },
  signRecord: {
    name: "sign_record",
    description: "Sign and date another site's record from its SHA-256 fingerprint alone. The first date for a record stands. Returns signedAt and checkAt, a public link to the signature. It proves when the record existed, not that its contents are true.",
    effect: "read",
    inputSchema: object({ fingerprint }),
  },
  checkRecord: {
    name: "check_record",
    description: "Check whether Revoka signed a record with this fingerprint, and when. ok false means it has not, or the record was changed. Signs nothing.",
    effect: "read",
    inputSchema: object({ fingerprint }),
  },
  receipts: {
    name: "get_receipts",
    description: "Read what happened under a limit: when it was signed, each check and each recorded purchase, and whether the signed log is intact. Changes nothing.",
    effect: "read",
    inputSchema: object({ code }),
  },
};

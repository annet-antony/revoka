// Where this site finds Revoka ID, the issuer it trusts for Revoka Check and Freeze.
// Local development uses the issuer Worker on port 8790 (cd worker; npx wrangler dev).
const local = typeof location !== "undefined" && /^(127\.0\.0\.1|localhost)$/.test(location.hostname);

export const REVOKA_ISSUER = local ? "http://127.0.0.1:8790" : "https://revoka-id.revokaopenagent.workers.dev";

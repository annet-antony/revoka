// Where this site finds Revoka ID, which stores the limits and the Freeze state.
// Local development uses the issuer Worker on port 8790 (cd worker; npx wrangler dev --port 8790).
const local = typeof location !== "undefined" && /^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname);

export const REVOKA_ISSUER = local ? "http://127.0.0.1:8790" : "https://revoka-id.revokaopenagent.workers.dev";

/** This site's home page and the network URL other sites put in their agent's tools. */
export const HOME = new URL("../", import.meta.url).href;
export const NETWORK_URL = new URL("../revoka", import.meta.url).href;

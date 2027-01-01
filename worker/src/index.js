// Revoka ID Worker: the issuer behind Revoka Check and Revoka Freeze.
// Routes and rules live in ./issuer.js. Deploy steps: docs/deploy.md
import { handleIssuer } from "./issuer.js";

export { LimitLedger } from "./issuer.js";

export default {
  fetch(request, env) {
    return handleIssuer(request, env);
  },
};

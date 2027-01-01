// Registers the page's own actions with the agent runtime. agent-manifest.json loads this
// module. The runtime asks the visitor to confirm set_limit (site.js words the dialog).
import { App } from "./js/app.js";
import { ACTIONS } from "./js/action-definitions.js";
import { LimitsClient } from "./js/limits-client.js";

export function registerActions(actions) {
  actions.register({ ...ACTIONS.facts, execute: () => LimitsClient.facts() });
  actions.register({ ...ACTIONS.setLimit, execute: (args) => App.page.setLimit(args) });
  actions.register({ ...ACTIONS.check, execute: (args) => App.page.check(args) });
  actions.register({ ...ACTIONS.signRecord, execute: async ({ fingerprint }) => LimitsClient.forAgent(await App.page.client.signRecord(fingerprint)) });
  actions.register({ ...ACTIONS.checkRecord, execute: async ({ fingerprint }) => LimitsClient.forAgent(await App.page.client.checkRecord(fingerprint)) });
  actions.register({ ...ACTIONS.receipts, execute: async ({ code }) => LimitsClient.forAgent(await App.page.showReceipts(code)) });
}

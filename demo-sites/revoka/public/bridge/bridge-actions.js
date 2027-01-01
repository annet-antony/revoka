// What Revoka shares with other agent sites. Any site may call every action here.
//
// The reads run in a hidden frame on this site. set_limit opens Revoka's own window, where
// the visitor sees the terms and who asked, and signs or declines (limit-window.js). The
// kit's advice is never to share a write with "*". Revoka does, on purpose: a limit only
// ever restricts what may be spent, it spends nothing, and only the visitor can sign it.
import { ACTIONS } from "../js/action-definitions.js";
import { LimitsClient } from "../js/limits-client.js";
import { LimitWindow } from "./limit-window.js";

const SHARED = { availability: "bridge", callerOrigins: ["*"] };

export function registerActions(actions, client = new LimitsClient()) {
  actions.register({ ...ACTIONS.facts, ...SHARED, execute: () => LimitsClient.facts() });
  actions.register({ ...ACTIONS.check, ...SHARED, execute: (args, context) => client.check(args, context?.callerOrigin) });
  actions.register({ ...ACTIONS.signRecord, ...SHARED, execute: async ({ fingerprint }) => LimitsClient.forAgent(await client.signRecord(fingerprint)) });
  actions.register({ ...ACTIONS.checkRecord, ...SHARED, execute: async ({ fingerprint }) => LimitsClient.forAgent(await client.checkRecord(fingerprint)) });
  actions.register({ ...ACTIONS.receipts, ...SHARED, execute: async ({ code }) => LimitsClient.forAgent(await client.receipts(code)) });
  actions.register({
    ...ACTIONS.setLimit,
    ...SHARED,
    confirmsInWindow: true,
    execute: (args, context) => LimitWindow.ask(client, args, context?.callerOrigin),
  });
}

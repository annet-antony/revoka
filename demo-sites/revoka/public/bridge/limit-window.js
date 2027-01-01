// The window where a visitor signs a limit that another site's assistant asked for. It is
// Revoka's own top-level window, so it uses the same wallet as Revoka's page and the
// calling page can neither read it nor click in it.
import { LimitsClient } from "../js/limits-client.js";

function element(tag, text = "", className = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

export class LimitWindow {
  /** :return: a promise of the signed limit, or ok false when refused or declined. */
  static ask(client, args, caller) {
    const check = LimitsClient.checkTerms(args);
    if (!check.ok) return check;
    return new Promise((resolve) => LimitWindow.show(client, check.terms, caller, resolve));
  }

  static show(client, terms, caller, resolve) {
    document.title = "Sign a spending limit - Revoka";
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = new URL("../styles.css", import.meta.url).href;
    document.head.append(sheet);

    const box = element("main", "", "window");
    const list = element("dl", "", "terms");
    const rows = { "Asked by": caller || "another site", ...LimitsClient.describe(terms) };
    for (const [label, value] of Object.entries(rows)) list.append(element("dt", label), element("dd", value));
    const message = element("p", "", "error");
    message.setAttribute("role", "alert");
    const sign = element("button", "Sign the limit");
    const decline = element("button", "Don't sign", "quiet");
    const actions = element("div", "", "buttons");
    actions.append(sign, decline);
    const title = element("h1", "Sign this spending limit?");
    title.tabIndex = -1;
    box.append(
      element("p", "Revoka", "brand"),
      title,
      element("p", "Agents that ask Revoka can spend up to this, and no more. Nothing is paid now. Only you can sign a new limit."),
      list,
      message,
      actions,
    );
    document.body.append(box);
    title.focus();

    decline.addEventListener("click", () => {
      resolve({ ok: false, reason: "The visitor declined the limit in Revoka's window. No limit exists." });
    });
    sign.addEventListener("click", async () => {
      sign.disabled = decline.disabled = true;
      const result = await client.setLimit(terms, caller);
      if (result.ok) {
        resolve(result);
        return;
      }
      message.textContent = result.reason;
      sign.disabled = decline.disabled = false;
    });
  }
}

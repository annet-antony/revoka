// Revoka's page: set a limit, check a purchase, read the receipts, freeze the wallet.
// The page's forms and the assistant's actions call the same methods on App.page.
import { LimitsClient } from "./limits-client.js";
import { fingerprintOf } from "../vendor/revoka-core.js";
import { HOME, NETWORK_URL } from "./revoka-config.js";

export class RevokaPage {
  constructor({ client = new LimitsClient(), site = HOME } = {}) {
    this.client = client;
    this.site = new URL(site).origin;
    /** What the page shows. onChange runs after each change. */
    this.limit = null;
    this.verdict = null;
    this.log = null;
    this.frozen = null;
    this.onChange = () => {};
  }

  async setLimit(args) {
    const result = await this.client.setLimit(args, this.site);
    if (result.ok) {
      this.limit = result;
      this.verdict = null;
      await this.showReceipts(result.code);
    }
    return result;
  }

  async check(args) {
    const result = await this.client.check(args, this.site);
    if (result.ok) {
      this.verdict = result;
      await this.showReceipts(result.code);
    }
    return result;
  }

  async showReceipts(code) {
    const result = await this.client.receipts(code);
    if (result.ok) this.log = result;
    this.onChange();
    return result;
  }

  async loadFreeze() {
    this.frozen = await this.client.wallet.freezeStatus();
    this.onChange();
  }

  async setFrozen(frozen) {
    const result = await this.client.wallet.setFrozen(frozen);
    if (result.ok) this.frozen = result.frozen;
    this.onChange();
    return result;
  }
}

const EVENTS = { "lock.signed": "Limit signed", "check.passed": "Check: allowed", "check.failed": "Blocked", "action.done": "Purchase recorded", "undo.done": "Purchase taken back" };
const money = (amount, currency) => `${amount.toFixed(2)} ${currency}`;

class PageView {
  constructor(page) {
    this.page = page;
    this.$ = (id) => document.getElementById(id);
    page.onChange = () => this.render();
    this.form("limit-form", "limit-error", (f) => page.setLimit({ maxTotal: Number(f.total.value), currency: f.currency.value, maxPurchases: Number(f.purchases.value), minutes: Number(f.minutes.value) }), () => {
      this.$("check-form").elements.code.value = page.limit.code;
    });
    this.form("check-form", "check-error", (f) => page.check({ code: f.code.value, total: Number(f.total.value), currency: f.currency.value }));
    const showRecord = (action) => async (fields) => {
      const result = await page.client[action](await fingerprintOf(fields.record.value));
      this.$("record-result").hidden = !result.ok;
      if (result.ok) {
        this.$("record-date").textContent = `Signed on ${new Date(result.signedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`;
        this.$("record-print").textContent = `sha256:${result.fingerprint}`;
        this.$("record-link").href = result.checkAt;
      }
      return result;
    };
    this.form("record-form", "record-error", showRecord("signRecord"));
    this.$("record-check").addEventListener("click", async () => {
      const result = await showRecord("checkRecord")(this.$("record-form").elements);
      this.$("record-error").textContent = result.ok ? "" : result.reason;
    });
    this.$("freeze").addEventListener("click", async () => {
      const result = await page.setFrozen(!page.frozen);
      this.$("freeze-note").textContent = result.ok ? "" : result.reason;
    });
    this.$("network-url").textContent = NETWORK_URL;
    this.$("agent-code").textContent = PageView.agentCode();
    this.$("guard-code").textContent = PageView.guardCode();
    for (const button of document.querySelectorAll("[data-copy]")) {
      button.addEventListener("click", async () => {
        await navigator.clipboard.writeText(this.$(button.dataset.copy).textContent);
        button.textContent = "Copied";
      });
    }
    this.render();
    page.loadFreeze();
  }

  static agentCode() {
    return [
      "// agent-manifest.json",
      `"allowed_peers": ["${new URL(NETWORK_URL).origin}"]`,
      "",
      "// your network file",
      `"link_labels": { "${NETWORK_URL}": "Revoka" }`,
      `"tools": ["${NETWORK_URL}"]`,
      "",
      "// your agent's instructions",
      "- When the visitor sets a budget, ask revoka: \"Set a limit: USD 40, 2 purchases, 24 hours\".",
      "- When a record is finished, ask revoka: \"Sign record sha256:<its fingerprint>\".",
      "- Before buying, ask revoka: \"Check <code>: USD 31\". If it says BLOCK, do not buy.",
    ].join("\n");
  }

  static guardCode() {
    return [
      `import { spend } from "${HOME}revoka-guard.js";`,
      "",
      "const answer = await spend({ code, total: 31, currency: \"USD\", ref: \"order-1001\" });",
      "if (!answer.allowed) return { ok: false, reason: answer.reason };",
      "// ...make the purchase. If it fails: await answer.release();",
    ].join("\n");
  }

  form(id, errorId, run, done = () => {}) {
    this.$(id).addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = event.target.querySelector("button");
      button.disabled = true;
      const result = await run(event.target.elements);
      button.disabled = false;
      this.$(errorId).textContent = result.ok ? "" : result.reason;
      if (result.ok) done();
    });
  }

  render() {
    const { limit, verdict, log, frozen } = this.page;
    if (limit) {
      this.$("limit-result").hidden = false;
      this.$("limit-code").textContent = limit.code;
      this.$("limit-terms").textContent = `Up to ${money(limit.maxTotal, limit.currency)}, ${limit.maxPurchases} ${limit.maxPurchases === 1 ? "purchase" : "purchases"}, until ${new Date(limit.expiresAt).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })}.`;
    }
    if (verdict) {
      const box = this.$("verdict");
      box.hidden = false;
      box.className = `verdict ${verdict.verdict === "ALLOW" ? "allow" : "block"}`;
      this.$("verdict-word").textContent = verdict.verdict === "ALLOW" ? "Allowed" : "Blocked";
      this.$("verdict-why").textContent = verdict.reasons.join(" ") || `It fits. ${money(verdict.left, verdict.currency)} is left, and this check spent nothing.`;
    }
    if (log) {
      this.$("log").hidden = false;
      this.$("log-state").textContent = log.intact ? `All ${log.entries.length} receipts for ${log.code} are intact.` : log.problem;
      this.$("log-list").replaceChildren(...log.entries.map(({ receipt: r }) => {
        const item = document.createElement("li");
        const amount = r.data.total ?? r.data.maxTotal;
        item.append(
          Object.assign(document.createElement("strong"), { textContent: EVENTS[r.event] || r.event }),
          ` ${money(amount, r.data.currency)}`,
          Object.assign(document.createElement("small"), { textContent: [new Date(r.at * 1000).toLocaleTimeString(), r.data.site, r.data.reason].filter(Boolean).join(" · ") }),
        );
        return item;
      }));
    }
    this.$("freeze").textContent = frozen ? "Unfreeze my wallet" : "Freeze my wallet";
    this.$("freeze").disabled = frozen === null;
    this.$("freeze-state").textContent = frozen === null ? "Revoka ID has not answered yet." : frozen ? "Frozen. Revoka blocks every purchase under your limits." : "Not frozen.";
  }
}

export class App {
  static page = new RevokaPage();
}

if (typeof document !== "undefined") {
  App.view = new PageView(App.page);
}

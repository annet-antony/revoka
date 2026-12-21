# Challenge checklist

Open Agentic Web Challenge (Devpost). Deadline: **11 Jan 2027, 17:00 Rome = 16:00 UTC**.
Aim to submit by **11 Jan, 12:00 Rome**.

Sources:
- Devpost rules page (requirements + judging criteria)
- Spec: https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md
- Checker: https://github.com/cognizant-ai-labs/agentic-web/tree/main/conformance (`check_site.mjs` + `README.md`)
- Working example to copy the shape from: `examples/guesthouse_agentified/` in that repo

---

## A. What to submit (Devpost)

- [ ] Public **https** URL of the agentic site
- [ ] Text description of features and functionality
- [ ] Video, **under 2 minutes**, on YouTube (public), showing the site running in a browser
  - [ ] Abi explains it in their own voice (not AI generated)
  - [ ] No third-party trademarks or copyrighted music (made-up brands only: RailCo, Demo Hotel)
- [ ] One or more screenshots
- [ ] If Mozilla Otari is used: Otari account email + one or two sentences on a problem met with Otari and how it could improve
- [ ] Optional: link any reusable tool we publish (e.g. `revoka-core`, `revoka-mcp`). Counts toward **Potential Impact**
- [ ] Repo is open source (licence: MIT ✓)

## B. What the site must contain (Devpost "What to Submit")

- [ ] A public, conforming `.json` file describing an agent network and its capabilities
- [ ] A `runtime` file that runs the agent network **in the browser**
- [ ] An interface where users or agents talk to the agent network (chat page)
- [ ] Optional: interface for visitors to configure LLMs and keys (BYOK)
- [ ] The network interacts with the website (site actions), and optionally with other agentic sites / is callable by them

## C. Judging criteria (how we win, not just pass)

- [ ] **Technological Implementation**: well built, makes real use of the spec (manifest, network, peer links, sly_data rules, irreversible-action consent)
- [ ] **Design**: a complete, coherent product experience, not only a proof of concept
- [ ] **Potential Impact**: a specific real problem for a real audience, shown working in the demo; shared tools count
- [ ] **Quality of the Idea**: creative, non-obvious, shows understanding of the problem space (agent trust, consent, undo)

## D. Files `check_site.mjs` reads (each must PASS)

Codes are the checker's own (see conformance/README.md "What it checks").

### Site and manifest
- [ ] **S1 site.url**: the site folder serves `agent-manifest.json` (or the page has `<link rel="agent-manifest">`)
- [ ] **S2 site.https**: https in production (http only for localhost testing with `--local-site`)
- [ ] **M1 manifest.read**: `agent-manifest.json` is a JSON object
- [ ] **M2 manifest.cors**: served with `Access-Control-Allow-Origin: *` (also on any redirect)
- [ ] **M3 manifest.networks**: `networks: [{ name, front_man, hocon }]`, 1 to 20 entries, unique names. Names use only ASCII letters, digits, `-`, `_`, `.`
- [ ] **M4 manifest.router**: `llm_router` with `base_url` (https URL or site path like `/api/llm`) and/or a usable `byok_router`
  - Default model without a visitor key = `base_url` pointing at **our own endpoint** that adds our key server-side (Cloudflare Worker), with `publisher_funded: true`
  - Never put a provider URL that needs a key directly in `base_url`
- [ ] **M5 manifest.peer_policy**: `allowed_peers: ["https://..."]` (exact origins) or `peer_policy: { mode: "open" }`
- [ ] **L1 links.read** (WARN only): optional `links.json`, JSON + CORS, maps names to partner network URLs

### Network file (the `hocon` the manifest points to, JSON is fine)
- [ ] **N1 network.read**: URL answers 200 over https
- [ ] **N2 network.cors**: `Access-Control-Allow-Origin: *`
- [ ] **N3 network.parse**: valid JSON/HOCON object
- [ ] **N4 network.data_only**: no `${...}` substitutions, no local paths (`C:\...`, `/home/...`)
- [ ] **N5 network.agents**: `tools` lists at least one agent object with a unique `name` (more than one agent preferred)
- [ ] **N6 network.front_agent**: manifest `front_man` is an agent in the network (not a coded/toolbox tool)
- [ ] **N7 network.model**: at least one agent has `instructions`
- [ ] **N8 network.references**: every entry in an agent's `tools` resolves (agent name, `website_<name>` site action, MCP URL, partner network URL, `links.json` name)
- [ ] **N9 network.peers** (WARN only): partner URLs are https and end in the network name
- [ ] **N10 network.grounded**: an agent can use a real capability (site action listed in `actions.agentTools`, reachable MCP server, etc.)
- [ ] **N11 network.private_context**: every `sly_data` allow rule names its fields explicitly. `true` or `"*"` **FAIL**
- [ ] **N12 network.coded_tools** (WARN only): coded tools ship with `coded_tools.bundle`
- [ ] Every agent / tool has a function description (else WARN)
- [ ] **F1 files.secrets**: **no API key** anywhere in manifest, `links.json` or network files

### Page check (checker opens the page in headless Chrome and chats)
- [ ] **P1 page.runs**: the model request goes **from the browser** to a router, carrying a published agent's instructions. A chat that runs on our own server FAILS
  - [ ] Page has a findable message box and send button. With custom chat UI, add `data-agent-check="input"` (and the send mark from how_it_works.md)
  - [ ] No sign-in wall in front of the chat
- [ ] **P2 page.model**: a real model accepts the page's request (needs `CONFORMANCE_<PROVIDER>_API_KEY` when we test; never fails us on our side)
- [ ] **P3 page.grounded**: an agent calls a capability the page offers and gets a non-refusal result
- [ ] **P4 page.asks**: every action marked `effect: "irreversible"` (or `irreversible: true`) **asks the visitor first**, and does nothing after "no"
  - Booking and undo = irreversible → must be marked and must confirm (also our own rule)
  - Action names starting with book/cancel/pay/delete etc. that are *not* marked get a WARN, so mark them
- [ ] **P5 page.partner** (WARN only): asks before contacting a partner site
- [ ] **P6 page.key**: the visitor's key goes **only** to the model router. No key hard-coded in our scripts or HTML

### Safety while the checker runs
- [ ] The checker really calls our actions with made-up values, irreversible ones too → demo backend must be **fake/test data only**
- [ ] Runtime: Node **22+** and Chrome/Chromium 120+ installed to run the checker

### How to run it
```powershell
# from "C:\Users\anton\Documents\My Projects" (agentic-web cloned next to revoka)
node agentic-web\conformance\check_site.mjs http://localhost:3001/ --local-site --show-browser
node agentic-web\conformance\check_site.mjs https://<our-site>/            # final, deployed
```
- [ ] Final deployed site: `Result: PASS` (paste the output below)

```
## Final `check_site.mjs` run (21 Dec 2026, live sites)

RailCo, https://revoka-railco.revokaopenagent.workers.dev/

```
PASS    S1 site.url: The URL leads to a published agent-manifest.json (§3.2, §3.3)
PASS    S2 site.https: The site uses HTTPS (§3.2, §3.3)
PASS    M1 manifest.read: agent-manifest.json is a public JSON object (§3.3)
PASS    M2 manifest.cors: Other sites can read agent-manifest.json (CORS) (§3.2, §3.3)
PASS    M3 manifest.networks: The manifest lists each network's name, front_man and hocon (§3.3)
PASS    M4 manifest.router: The manifest names a default or BYOK LLM router (§3.3, §4)
PASS    M5 manifest.peer_policy: The manifest states a peer policy (§3.3)
PASS    L1 links.read: links.json, when published, is public JSON (§3.3)
PASS    N1 network.read: The network file is public (§3.3)
PASS    N2 network.cors: Other sites can read the network file (CORS) (§3.2, §3.3)
PASS    N3 network.parse: The network file is a JSON or HOCON object (§2, §3.3)
PASS    N4 network.data_only: The network is resolved data (§2, §2.2)
PASS    N5 network.agents: The network has one or more agents with unique names (§2.1, §6)
PASS    N6 network.front_agent: The manifest's front_man is an agent in the network (§1.2, §3.1, §3.3)
PASS    N7 network.model: At least one agent has instructions (§2.1, §6)
PASS    N8 network.references: Every tool an agent lists can be found (§2.1, §3.1)
PASS    N9 network.peers: Partner network URLs use HTTPS and end in a network name (§3.2)
PASS    N10 network.grounded: The site offers a grounded capability: MCP, a site action, or a coded or toolbox tool (§6)
PASS    N11 network.private_context: Private-context allow rules name their fields (§2.1, §3.2, §5)
PASS    N12 network.coded_tools: Coded tools come with a declared bundle (§2.2, §5)
PASS    F1 files.secrets: No API key in the public files (§4)
PASS    R1 runtime.reference: How the reference runtime would run the network (not a spec rule)
PASS    P1 page.runs: The page runs its published network on a model (§3, §6)
PASS    P2 page.model: A real model accepts the page's request (§3, §6)
PASS    P3 page.grounded: The agents call a grounded capability (§6)
PASS    P4 page.asks: The page asks before an action marked irreversible (§3.1)
PASS    P5 page.partner: The page asks before it contacts a partner (§3.2, §4)
PASS    P6 page.key: The visitor's key goes only to the model router (§4)
Result: PASS. The files and the page meet the Stage 1 criteria.
```

Lumenlake Hotel, https://revoka-hotel.revokaopenagent.workers.dev/

```
PASS    S1 site.url: The URL leads to a published agent-manifest.json (§3.2, §3.3)
PASS    S2 site.https: The site uses HTTPS (§3.2, §3.3)
PASS    M1 manifest.read: agent-manifest.json is a public JSON object (§3.3)
PASS    M2 manifest.cors: Other sites can read agent-manifest.json (CORS) (§3.2, §3.3)
PASS    M3 manifest.networks: The manifest lists each network's name, front_man and hocon (§3.3)
PASS    M4 manifest.router: The manifest names a default or BYOK LLM router (§3.3, §4)
PASS    M5 manifest.peer_policy: The manifest states a peer policy (§3.3)
PASS    L1 links.read: links.json, when published, is public JSON (§3.3)
PASS    N1 network.read: The network file is public (§3.3)
PASS    N2 network.cors: Other sites can read the network file (CORS) (§3.2, §3.3)
PASS    N3 network.parse: The network file is a JSON or HOCON object (§2, §3.3)
PASS    N4 network.data_only: The network is resolved data (§2, §2.2)
PASS    N5 network.agents: The network has one or more agents with unique names (§2.1, §6)
PASS    N6 network.front_agent: The manifest's front_man is an agent in the network (§1.2, §3.1, §3.3)
PASS    N7 network.model: At least one agent has instructions (§2.1, §6)
PASS    N8 network.references: Every tool an agent lists can be found (§2.1, §3.1)
PASS    N9 network.peers: Partner network URLs use HTTPS and end in a network name (§3.2)
PASS    N10 network.grounded: The site offers a grounded capability: MCP, a site action, or a coded or toolbox tool (§6)
PASS    N11 network.private_context: Private-context allow rules name their fields (§2.1, §3.2, §5)
PASS    N12 network.coded_tools: Coded tools come with a declared bundle (§2.2, §5)
PASS    F1 files.secrets: No API key in the public files (§4)
PASS    R1 runtime.reference: How the reference runtime would run the network (not a spec rule)
PASS    P1 page.runs: The page runs its published network on a model (§3, §6)
PASS    P2 page.model: A real model accepts the page's request (§3, §6)
PASS    P3 page.grounded: The agents call a grounded capability (§6)
PASS    P4 page.asks: The page asks before an action marked irreversible (§3.1)
PASS    P5 page.partner: The page asks before it contacts a partner (§3.2, §4)
PASS    P6 page.key: The visitor's key goes only to the model router (§4)
Result: PASS. The files and the page meet the Stage 1 criteria.
```

```

## E. Our own rules (from the plan)

- [ ] Works with the default model when the visitor has no key
- [ ] BYOK works; the key is never stored server-side or logged
- [ ] Made-up brands only (RailCo, Demo Hotel); no real company names or logos
- [ ] Every booking needs user confirmation
- [ ] Every undo needs user confirmation
- [ ] gitleaks clean, Semgrep clean
- [ ] Promptfoo attack suite passes
- [ ] README explains how to run it in under 5 minutes

## F. What this changes in our scaffold

- Each demo site (RailCo, Demo Hotel) must become an **agentic site**: `agent-manifest.json`, a `*.network.json` (Neuro SAN format), optional `links.json`, the browser runtime, and a chat page. Copy the shape from `examples/guesthouse_agentified/`.
- Booking / undo become **site actions** (`website_book`, `website_undo`) listed in `actions.agentTools`, marked `effect: "irreversible"`.
- Revoka Lock / Check / Bonds / Receipts run **inside those site actions** (in the browser) and in the Worker. That's where Revoka adds value on top of the spec.
- The Worker also hosts the default-model router endpoint (`/api/llm`) that adds our key server-side.
- RailCo ↔ Demo Hotel can link as **peer networks** (spec's cross-site feature), which shows Revoka Check between two agentic sites.

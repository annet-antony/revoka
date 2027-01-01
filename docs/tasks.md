# Revoka: task list to submission

Deadline: **11 Jan 2027, 17:00 Rome**. Target: submit by **11 Jan, 12:00**.
Tick a box when it is done. ✅ = already done.

## Phase 0: Foundations (done)
- [x] ✅ Scaffold, GitHub repo, CI
- [x] ✅ Challenge checklist (`docs/challenge-checklist.md`)
- [x] ✅ RailCo as an agentic site, passing the checker locally
- [x] ✅ RailCo restyled
- [x] ✅ 0.1 `git push` the two local commits (7111d83, e21a4fe)

## Phase 1: Revoka Lock, the core idea (done 17 Dec)
- [x] ✅ 1.1 `scripts/gen-keys.mjs`: make a dev Ed25519 keypair in `keys/`
- [x] ✅ 1.2 `scripts/validate-schemas.mjs`: check `schemas/examples/*` with Ajv
- [x] ✅ 1.3 Write `docs/spec-lock.md` (purpose, format, what a site must check)
- [x] ✅ 1.4 `packages/revoka-js/src/lock.js`: `signLock` + `verifyLock` (signature, `aud`, `exp`, replayed `jti`)
- [x] ✅ 1.5 Turn the 5 lock `todo` tests into real tests
- [x] ✅ 1.6 Browser build of `revoka-core` that RailCo's page can import
- [x] ✅ 1.7 RailCo: "Confirm intent" step makes a Lock (route, date, max price, max passengers) before the agent can book
- [x] ✅ 1.8 RailCo `bookTicket` refuses without a valid Lock, or when the booking is outside the Lock's limits
- [x] ✅ 1.9 Re-run `check_site.mjs`: still PASS

## Phase 2: Receipts + Worker (22 to 27 Dec)
- [x] ✅ 2.1 `receipts.js`: hash chain (`hashReceipt`, `appendReceipt`, `verifyChain`) + tests
- [x] ✅ 2.2 RailCo shows a "Receipts" panel (lock signed → booked)
- [x] ✅ 2.3 Cloudflare account + `wrangler login`
- [x] 2.4 Revoka ID Worker: `/.well-known/revoka.json` (public keys), `/lock/attest`, `/health`
- [x] ✅ 2.5 Default model: `/api/llm` calls Claude with the site's key (Worker secret), so visitors without a key can chat (manifest `publisher_funded: true`). Code: `worker/src/llm-proxy.js`, `demo-sites/railco/worker.js`
- [x] 2.6 Revoka ID: Freeze state in KV (`GET /freeze/:jkt`, signed `POST /freeze`)
- [x] ✅ 2.7 RailCo live at https://revoka-railco.revokaopenagent.workers.dev (one Worker: site + `/api/llm`, see `docs/deploy.md`)
- [x] ✅ 2.8 `check_site.mjs` against the **deployed** RailCo: **Result: PASS** (all 28 checks, 21 Dec)

## Phase 3: Bonds, undo and Demo Hotel (28 Dec to 3 Jan)
- [x] ✅ 3.1 `bonds.js`: `issueBond`, `verifyBond`, `closeBond` + tests
- [x] ✅ 3.2 RailCo returns a signed Bond with each booking; `cancel_booking` action (irreversible, asks first) closes it with a closure certificate
- [x] ✅ 3.3 Demo Hotel as a second agentic site (copy RailCo's structure: hotel data, rooms, book, cancel)
- [x] ✅ 3.4 Demo Hotel also requires a Lock and returns a Bond
- [x] 3.5 Link the two sites as partners (read-only: each asks the other what it offers, with the consent card; booking stays on each site under its own Lock)
- [x] 3.6 Revoka Check: a site accepts a Lock only with an attestation from a trusted issuer, checked against the keys on the issuer's official domain
- [x] 3.7 Revoka Freeze button: one click, sites refuse agent actions from that wallet (fails closed)
- [x] 3.8 "Undo my trip": undo every open Bond on a site after one confirmation, each with a closure certificate (per site: browsers keep each site's wallet separate)

## Phase 4: Polish and extras (4 to 7 Jan)
- [ ] 4.1 BYOK settings tested with at least 2 providers; key never logged or stored server-side
- [x] 4.2 `revoka-mcp` server (propose intent, list bonds, undo, freeze, receipts): the shared tool for "Potential Impact"
- [ ] 4.3 Cedar policy check in the sites (optional if time is short)
- [x] 4.4 Design pass on both sites (mobile layout, empty states, error messages)
- [x] 4.5 Fill all 5 spec docs and the threat model
- [ ] 4.6 Publish `revoka-core` and `revoka-mcp` on npm (Abi: `npm login`, then `npm publish` in each package)

## Phase 4b: Revoka as an agent other teams call
- [x] 4.7 RailCo and the hotel share their live data under the names their agents use (the old names gave callers nothing)
- [x] 4.8 `demo-sites/revoka` and the `/limits` API: shared signed limit, check, receipts, Freeze (`docs/spec-limits.md`)
- [x] 4.9 RailCo and the hotel call Revoka, and refuse a booking that does not fit the visitor's shared limit
- [x] 4.9b Limits of 15 minutes, 1 hour or 24 hours, taking back a failed purchase, and signed dates on other sites' records (`docs/spec-stamps.md`)
- [ ] 4.10 Deploy Revoka ID, Revoka, then both sites (`docs/deploy.md`), and check with the real model
- [x] 4.10b Revoka asks Agent Customs (another team) to inspect a site, after the visitor agrees
- [ ] 4.11 Invite other teams, and list Revoka in agentic-web's `docs/agentic_websites.md`

## Phase 5: Safety tests (8 to 9 Jan)
- [x] 5.1 Attack suite (`npm run test:attacks`): 21 attacks covering every threat, all blocked; on-page attack demo on both sites
- [x] 5.2 gitleaks clean (all commits); Semgrep project rules clean; both run in CI
- [x] 5.3 Final `check_site.mjs` on both live sites with the real model: PASS 28/28 each (output in the checklist). Re-run after any change before submitting

## Phase 6: Submission (10 to 11 Jan)
- [ ] 6.1 README: what Revoka is, how to run in 5 minutes, architecture picture
- [ ] 6.2 Record the video (< 2 min, your own voice, made-up brands only), upload to YouTube as public
- [ ] 6.3 Screenshots
- [ ] 6.4 Devpost text description (problem, solution, how it uses the spec)
- [ ] 6.5 Otari email + one problem/improvement sentence (if Otari is used)
- [ ] 6.6 Submit on Devpost by 11 Jan 12:00 Rome

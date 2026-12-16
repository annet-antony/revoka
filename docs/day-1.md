# Day 1: where to start

Goal for today: the repo is on GitHub, installs cleanly, and you can **make a key,
sign nothing yet, but validate an intent**. Small wins, all foundations.

Time needed: about 3 to 4 hours.

## 0. Tools (15 min)
Open PowerShell in the `revoka` folder and check:
```powershell
node -v     # need v20 or newer
npm -v
git --version
code .      # open in VS Code
```

## 1. Understand the judge before writing code (45 min)
- Read the Open Web Agents challenge rules fully. Copy every hard requirement into
  `docs/challenge-checklist.md`.
- Find `check_site.mjs` from the challenge. Save it as `scripts/check_site.mjs`
  (if the rules allow) and read it. Write down in the checklist **exactly what it
  checks** (URLs, headers, files like `/.well-known/...`, response shapes).
  This decides the shape of the demo sites, so do it first.

## 2. Install and run the scaffold (10 min)
```powershell
npm install
npm test
```
You should see 1 passing test and several `todo` tests. That's expected.

## 3. First commit and push (10 min)
```powershell
git add .
git commit -m "chore: project scaffold"
git push -u origin main
```
Then open the repo on GitHub and check that the **Actions** tab ran CI.

## 4. Implement `scripts/gen-keys.mjs` (45 min)
```powershell
npm i jose
```
Follow the numbered comments in the file. Done when `npm run keys` creates
`keys/dev.private.jwk.json` and `keys/dev.public.jwk.json`, and
`git status` does **not** show the `keys/` folder (it's git-ignored).

## 5. Implement `scripts/validate-schemas.mjs` (45 min)
```powershell
npm i -D ajv ajv-formats
```
Done when `npm run validate:schemas` prints PASS for
`schemas/examples/intent.railco.json`. Then break the example on purpose
(e.g. delete `confirmed`) and check it prints FAIL. Put it back.

## 6. Write the Lock spec (30 min)
Fill the Purpose, Data format and Verification rules sections of
`docs/spec-lock.md`. Adjust `schemas/intent.schema.json` if your thinking changes.
This is the core idea of Revoka, so the words matter for judges too.

## 7. Commit (5 min)
```powershell
git add .
git commit -m "feat: dev key generation and schema validation"
git push
```

---

## Day 2 preview
Implement `signLock` and `verifyLock` in `packages/revoka-js/src/lock.js` and turn
the `todo` tests in `test/lock.test.js` into real ones. That gives you the first
end-to-end proof: confirmed intent → signed JWS → verified, and wrong site /
expired / replayed all rejected.

## Rough plan to the deadline (11 Jan 2027, 17:00 Rome)
| Dates | Focus |
|---|---|
| 16 to 20 Dec | Lock + Receipts in `revoka-js`, with tests |
| 21 to 27 Dec | Worker (signing, Freeze, `.well-known`), RailCo demo verifies Locks |
| 28 Dec to 3 Jan | Bonds + undo flow with confirmation, Demo Hotel, Revoka Check |
| 4 to 7 Jan | Agent UI: default model + BYOK, MCP server, Cedar policy |
| 8 to 9 Jan | Promptfoo attacks, gitleaks, Semgrep, `check_site.mjs` passing |
| 10 to 11 Jan | README, demo video, submit **early** (by 11 Jan noon) |

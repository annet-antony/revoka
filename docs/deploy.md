# Deploying RailCo to Cloudflare

RailCo runs as **one Cloudflare Worker**: it serves the static site from
`demo-sites/railco/public/` and answers `/api/llm/chat/completions`, the
site-paid AI endpoint. Because both live on the same https address, the
manifest can say `"base_url": "/api/llm"` and no CORS setup is needed for chat.

## How the default model works

1. A visitor with no key opens RailCo. The runtime sees
   `"publisher_funded": true` in `agent-manifest.json`, so it calls `/api/llm`
   with **no key**.
2. `worker/src/llm-proxy.js` turns the request (OpenAI chat format, which the
   runtime speaks) into a Claude Messages API call, adds the site's key from the
   Worker secret `ANTHROPIC_API_KEY`, and streams Claude's reply back in the
   format the runtime reads.
3. A visitor who adds their own key in ⚙ AI model settings switches to
   `byok_router` (Otari). Their key never reaches our Worker.

Limits that protect the key:

| Limit | Where |
| --- | --- |
| Monthly spend limit | Claude Console → Settings → Limits (set it!) |
| 20 chat calls per minute per visitor IP | `[[ratelimits]]` in `wrangler.toml` |
| Only RailCo's own pages (Origin check) | `ALLOWED_ORIGINS` var, same origin always allowed |
| `max_tokens` 4096, request ≤ 200 KB | `MAX_TOKENS` var, `llm-proxy.js` |
| Model and effort fixed by the site | `CLAUDE_MODEL`, `CLAUDE_EFFORT` vars |

## One-time setup (on your PC)

```powershell
cd "C:\Users\anton\Documents\My Projects\revoka"
npm install                      # installs wrangler and the Claude SDK
cd demo-sites\railco
npx wrangler login               # opens the browser, click "Allow"
npx wrangler secret put ANTHROPIC_API_KEY
#   paste the Claude key when asked (it is not shown, and never saved in the repo)
npm run deploy
```

`npm run deploy` prints the address, such as
`https://revoka-railco.<your-subdomain>.workers.dev`.

## Local testing

Create `demo-sites/railco/.dev.vars` (it is in `.gitignore`):

```text
ANTHROPIC_API_KEY=your-key-here
```

Then `npm run dev` in `demo-sites/railco` and open http://127.0.0.1:3001/.
`npm run dev:static` still serves the files without the Worker (chat then needs
your own key).

## Check the deployed site

```powershell
cd "C:\Users\anton\Documents\My Projects"
node agentic-web\conformance\check_site.mjs https://revoka-railco.<your-subdomain>.workers.dev/
```

## Lumenlake Hotel (Demo Hotel)

The hotel is deployed the same way, as its own Worker `revoka-hotel`:

```powershell
cd "C:\Users\anton\Documents\My Projects\revoka\demo-sites\demo-hotel"
npx wrangler secret put ANTHROPIC_API_KEY   # the same Claude key is fine
npm run deploy
```

Its address is `https://revoka-hotel.<your-subdomain>.workers.dev`.

## Revoka ID (issuer for Revoka Check and Freeze)

Both sites trust one issuer, `https://revoka-id.revokaopenagent.workers.dev`
(`demo-sites/*/public/js/revoka-config.js`). Deploy it once:

```powershell
cd "C:\Users\anton\Documents\My Projects\revoka"
node scripts/gen-keys.mjs --name issuer
cd worker
npx wrangler deploy
Get-Content ..\keys\issuer.private.jwk.json -Raw | npx wrangler secret put REVOKA_SIGNING_JWK
```

- `wrangler deploy` creates the `REVOKA_STATE` KV namespace on the first run.
- The private key file stays in `keys\` (git ignores it). Never paste it anywhere else.
- Check: `https://revoka-id.revokaopenagent.workers.dev/.well-known/revoka.json` shows one
  public key, and no `"d"` field.
- `ALLOWED_AUDIENCES` in `worker/wrangler.toml` lists the sites it vouches for.

## Revoka (the agent other sites call)

Deploy in this order, because RailCo and the hotel link to Revoka and Revoka needs the limits API:

```powershell
cd "C:\Users\anton\Documents\My Projects\revoka\worker"
npx wrangler deploy                          # adds the limits (Durable Object) to Revoka ID
cd ..\demo-sites\revoka
npm run deploy                               # creates the Worker "revoka"
npx wrangler secret put ANTHROPIC_API_KEY    # the same Claude key is fine
```

Then redeploy both sites (`npm run deploy` in `demo-sites\railco` and `demo-sites\demo-hotel`).

Local testing: put `REVOKA_SIGNING_JWK='<contents of keys/issuer.private.jwk.json>'` in
`worker/.dev.vars`, run `npx wrangler dev --port 8790` in `worker`, and run each site with
`npm run dev` (use `--inspector-port` if two `wrangler dev` runs clash). Pages on
127.0.0.1 use the local issuer automatically.

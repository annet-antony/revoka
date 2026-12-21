# Lumenlake Hotel (Demo Hotel)

A made-up lakeside hotel in Lakeside, a RailCo station. **Fictional brand**: not a real company.
It is the second agentic site of the Revoka demo, built the same way as RailCo:

- `public/` is the static site: page logic in `js/app.js`, rooms and rules in `js/hotel-data.js`,
  agent tools in `site-actions.js`, the agent network in `lumenlake.hocon` (built into
  `lumenlake.network.json` by `npm run build`).
- Every agent booking needs a **Revoka Lock** (check-in date, most nights, most money) and
  returns a signed **Revoka Bond** (free cancellation until 48 h before check-in).
- `cancel_booking` undoes a booking by its Bond after the visitor confirms, and returns a
  signed closure certificate.
- `worker.js` + `wrangler.toml` serve the site and the site-paid Claude endpoint `/api/llm`
  from one Cloudflare Worker (see `docs/deploy.md`).

Run locally: `npm run dev` (needs `.dev.vars` with `ANTHROPIC_API_KEY`), then open
http://127.0.0.1:3002/. Tests: `npm test`.

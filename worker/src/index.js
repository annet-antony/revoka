// Cloudflare Worker: signing service + Freeze state.
// Routes (TODO):
//   GET  /.well-known/revoka.json   -> public JWKS + agent metadata (used by Revoka Check)
//   POST /lock/sign                 -> sign a USER-CONFIRMED intent
//   GET  /freeze/:sub               -> { frozen: boolean }
//   POST /freeze/:sub               -> turn Freeze on/off (user only)
//   POST /receipts                  -> append to receipt chain

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/health') return Response.json({ ok: true });
    // TODO: route table
    return new Response('Not found', { status: 404 });
  },
};

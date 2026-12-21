// Lumenlake Hotel on Cloudflare: one Worker serves the static site (public/) and the
// site-paid AI endpoint at /api/llm, so both share one https address.
import { handleChat } from "../../worker/src/llm-proxy.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/llm/chat/completions") return handleChat(request, env);
    if (url.pathname === "/api/health") return Response.json({ ok: true, site: "lumenlake" });
    if (url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
    return env.ASSETS.fetch(request);
  },
};

// Revoka default-model proxy ("publisher funded" router, spec section 4).
//
// The agent runtime in the browser speaks the OpenAI chat-completions format:
//   POST <base_url>/chat/completions  { model, messages, tools?, stream: true }
// and reads the reply as OpenAI-style server-sent events.
//
// This module turns that request into a Claude Messages API call made with the
// site's own key (a Worker secret, never sent to the browser), and streams
// Claude's reply back in the format the runtime reads. The visitor's key is never
// involved: visitors with their own key use the manifest's byok_router instead.

import Anthropic from "@anthropic-ai/sdk";

export const DEFAULTS = {
  model: "claude-opus-5-5",
  effort: "low", // booking chat: short answers, low effort keeps cost and wait down
  maxTokens: 4096,
  maxBodyBytes: 200_000,
};

const CORS_HEADERS = {
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

// ---------- request: OpenAI format -> Claude Messages ----------

function textOf(content) {
  if (content == null) return "";
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === "string" ? part : part?.type === "text" ? part.text || "" : ""))
      .join("");
  }
  return String(content);
}

// Claude tool-use ids allow only letters, digits, "_" and "-".
export function safeToolId(id, n) {
  const clean = String(id || "").replace(/[^a-zA-Z0-9_-]/g, "_");
  return clean || `call_${n}`;
}

function parseArgs(args) {
  if (args && typeof args === "object") return args;
  try {
    const value = JSON.parse(args || "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

/**
 * Convert an OpenAI-style chat request body into Claude Messages API params.
 * :return: { system, messages, tools }
 */
export function toClaudeRequest(body) {
  const systemParts = [];
  const out = [];
  let n = 0;

  const push = (role, blocks) => {
    if (!blocks.length) return;
    const last = out[out.length - 1];
    if (last && last.role === role) last.content.push(...blocks);
    else out.push({ role, content: blocks });
  };

  for (const m of body.messages || []) {
    if (!m || typeof m !== "object") continue;
    if (m.role === "system" || m.role === "developer") {
      const t = textOf(m.content).trim();
      if (t) systemParts.push(t);
    } else if (m.role === "user") {
      const t = textOf(m.content);
      push("user", t.trim() ? [{ type: "text", text: t }] : []);
    } else if (m.role === "assistant") {
      const blocks = [];
      const t = textOf(m.content);
      if (t.trim()) blocks.push({ type: "text", text: t });
      for (const tc of m.tool_calls || []) {
        n += 1;
        blocks.push({
          type: "tool_use",
          id: safeToolId(tc.id, n),
          name: tc.function?.name || "unknown_tool",
          input: parseArgs(tc.function?.arguments),
        });
      }
      push("assistant", blocks);
    } else if (m.role === "tool") {
      n += 1;
      push("user", [{
        type: "tool_result",
        tool_use_id: safeToolId(m.tool_call_id, n),
        content: textOf(m.content) || "(no output)",
      }]);
    }
  }

  // Claude needs the conversation to start with the user.
  if (out.length && out[0].role !== "user") out.unshift({ role: "user", content: [{ type: "text", text: "(start)" }] });

  const tools = (body.tools || [])
    .filter((t) => t?.type === "function" && t.function?.name)
    .map((t) => ({
      name: t.function.name,
      description: t.function.description || "",
      input_schema: t.function.parameters && typeof t.function.parameters === "object"
        ? t.function.parameters
        : { type: "object", properties: {} },
      // Tool input streams as it is written. The proxy still waits for each call
      // to finish and checks its JSON before passing it on (see streamAsOpenAI).
      eager_input_streaming: true,
    }));

  return { system: systemParts.join("\n\n"), messages: out, tools };
}

// ---------- response: Claude stream events -> OpenAI chunks ----------

const FINISH = { end_turn: "stop", stop_sequence: "stop", tool_use: "tool_calls", max_tokens: "length", refusal: "content_filter", pause_turn: "stop" };

/**
 * Read Claude stream events and yield OpenAI chat.completion.chunk objects.
 * Tool calls are held until their block ends and their input is valid JSON, so
 * the runtime never gets a cut-off call.
 */
export async function* streamAsOpenAI(events, { id = "chatcmpl-revoka", created = Math.floor(Date.now() / 1000) } = {}) {
  let model = "";
  const chunk = (delta, finish_reason = null, extra = {}) => ({
    id, object: "chat.completion.chunk", created, model,
    choices: [{ index: 0, delta, finish_reason }], ...extra,
  });
  const blocks = new Map(); // index -> { type, id, name, json }
  let toolIndex = 0;
  let stopReason = null;
  let usage = { input_tokens: 0, output_tokens: 0 };
  let sentRole = false;

  for await (const ev of events) {
    if (ev.type === "message_start") {
      model = ev.message?.model || model;
      if (ev.message?.usage) usage = { ...usage, ...ev.message.usage };
      if (!sentRole) { sentRole = true; yield chunk({ role: "assistant", content: "" }); }
    } else if (ev.type === "content_block_start") {
      const b = ev.content_block || {};
      blocks.set(ev.index, { type: b.type, id: b.id, name: b.name, json: "" });
    } else if (ev.type === "content_block_delta") {
      const b = blocks.get(ev.index);
      if (ev.delta?.type === "text_delta" && ev.delta.text) {
        yield chunk({ content: ev.delta.text });
      } else if (ev.delta?.type === "input_json_delta" && b) {
        b.json += ev.delta.partial_json || "";
      }
      // thinking deltas, signatures and other block types are not passed on.
    } else if (ev.type === "content_block_stop") {
      const b = blocks.get(ev.index);
      if (b?.type === "tool_use") {
        let input;
        try {
          input = b.json.trim() ? JSON.parse(b.json) : {};
        } catch {
          input = null;
        }
        if (input && typeof input === "object" && !Array.isArray(input)) {
          yield chunk({
            tool_calls: [{ index: toolIndex, id: b.id, type: "function", function: { name: b.name, arguments: JSON.stringify(input) } }],
          });
          toolIndex += 1;
        }
      }
    } else if (ev.type === "message_delta") {
      if (ev.delta?.stop_reason) stopReason = ev.delta.stop_reason;
      if (ev.usage) usage = { ...usage, ...ev.usage };
    }
  }

  if (stopReason === "refusal") {
    yield chunk({ content: "\n\nSorry, I can't help with that request." });
  } else if (stopReason === "max_tokens" && toolIndex === 0) {
    yield chunk({ content: "\n\n(The reply was cut short. Please ask again in a shorter way.)" });
  }
  const finish = toolIndex > 0 && stopReason === "tool_use" ? "tool_calls" : FINISH[stopReason] || "stop";
  const prompt = (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0) + (usage.cache_creation_input_tokens || 0);
  yield chunk({}, finish, {
    usage: { prompt_tokens: prompt, completion_tokens: usage.output_tokens || 0, total_tokens: prompt + (usage.output_tokens || 0) },
  });
}

// ---------- HTTP handler ----------

export function corsHeaders(request, env) {
  const origin = request.headers.get("Origin");
  const allowed = String(env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  const self = new URL(request.url).origin;
  if (!origin || origin === self || allowed.includes(origin)) {
    return { ...CORS_HEADERS, "Access-Control-Allow-Origin": origin || self, Vary: "Origin" };
  }
  return { ...CORS_HEADERS, Vary: "Origin" };
}

function plain(status, text, headers) {
  return new Response(text, { status, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
}

/**
 * Handle POST .../chat/completions (and the CORS preflight).
 * env: ANTHROPIC_API_KEY (secret), ANTHROPIC_BASE_URL (tests only), CLAUDE_MODEL, CLAUDE_EFFORT, MAX_TOKENS,
 *      ALLOWED_ORIGINS, LLM_LIMIT (optional rate-limit binding).
 * deps.client lets tests pass a fake Anthropic client.
 */
export async function handleChat(request, env, deps = {}) {
  const cors = corsHeaders(request, env);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "POST") return plain(405, "Use POST.", cors);

  const origin = request.headers.get("Origin");
  if (origin && !cors["Access-Control-Allow-Origin"]) return plain(403, "This site's free assistant only works on its own pages.", cors);
  if (!env.ANTHROPIC_API_KEY && !deps.client) {
    return plain(503, "The site's free assistant is not set up yet. Add your own key in ⚙ AI model settings.", cors);
  }

  if (env.LLM_LIMIT) {
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const { success } = await env.LLM_LIMIT.limit({ key: ip });
    if (!success) return plain(429, "You're sending messages very fast. Wait a minute, or add your own key in ⚙ AI model settings.", cors);
  }

  const raw = await request.text();
  if (raw.length > DEFAULTS.maxBodyBytes) return plain(413, "This conversation is too long for the free assistant. Reload the page to start again.", cors);
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return plain(400, "The request was not valid JSON.", cors);
  }

  const { system, messages, tools } = toClaudeRequest(body);
  if (!messages.length) return plain(400, "There is no message to answer.", cors);

  const params = {
    model: env.CLAUDE_MODEL || DEFAULTS.model,
    max_tokens: Number(env.MAX_TOKENS) || DEFAULTS.maxTokens,
    messages,
    output_config: { effort: env.CLAUDE_EFFORT || DEFAULTS.effort },
    // If a safety check declines, the API retries on a suitable model itself.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
  };
  if (system) params.system = system;
  if (tools.length) params.tools = tools;

  const client = deps.client || new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, ...(env.ANTHROPIC_BASE_URL ? { baseURL: env.ANTHROPIC_BASE_URL } : {}) });
  let stream;
  try {
    stream = client.beta.messages.stream(params);
  } catch (err) {
    return errorResponse(err, cors);
  }

  const enc = new TextEncoder();
  const iterator = streamAsOpenAI(stream)[Symbol.asyncIterator]();
  // Read the first chunk before answering, so an API error becomes a proper status.
  let first;
  try {
    first = await iterator.next();
  } catch (err) {
    return errorResponse(err, cors);
  }

  const out = new ReadableStream({
    async start(controller) {
      try {
        let step = first;
        while (!step.done) {
          controller.enqueue(enc.encode(`data: ${JSON.stringify(step.value)}\n\n`));
          step = await iterator.next();
        }
        controller.enqueue(enc.encode("data: [DONE]\n\n"));
      } catch (err) {
        console.error("claude stream failed", err?.status, err?.message);
        controller.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "\n\n(The assistant stopped unexpectedly. Please try again.)" }, finish_reason: "stop" }] })}\n\n`));
        controller.enqueue(enc.encode("data: [DONE]\n\n"));
      } finally {
        controller.close();
      }
    },
    cancel() {
      stream?.abort?.();
    },
  });

  return new Response(out, {
    headers: {
      ...cors,
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Nsdeploy-LLM-Route": "publisher-funded-claude",
    },
  });
}

function errorResponse(err, cors) {
  const status = err?.status;
  console.error("claude request failed", status, err?.message);
  if (err instanceof Anthropic.RateLimitError || status === 429) {
    return plain(429, "The site's free assistant is busy or has used today's allowance. Try again later, or add your own key in ⚙ AI model settings.", cors);
  }
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    return plain(503, "The site's free assistant is not available right now. Add your own key in ⚙ AI model settings.", cors);
  }
  return plain(502, "The site's free assistant could not answer. Please try again.", cors);
}

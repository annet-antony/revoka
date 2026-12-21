import { test } from "node:test";
import assert from "node:assert/strict";
import { toClaudeRequest, streamAsOpenAI, handleChat, safeToolId } from "../src/llm-proxy.js";

async function* events(list) { for (const e of list) yield e; }
async function collect(gen) { const out = []; for await (const c of gen) out.push(c); return out; }

const TOOL_TURN = [
  { type: "message_start", message: { model: "claude-opus-5-5", usage: { input_tokens: 50, output_tokens: 0 } } },
  { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } },
  { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "secret plan" } },
  { type: "content_block_stop", index: 0 },
  { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } },
  { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Let me search." } },
  { type: "content_block_stop", index: 1 },
  { type: "content_block_start", index: 2, content_block: { type: "tool_use", id: "toolu_1", name: "search_trains", input: {} } },
  { type: "content_block_delta", index: 2, delta: { type: "input_json_delta", partial_json: '{"from":"Northport",' } },
  { type: "content_block_delta", index: 2, delta: { type: "input_json_delta", partial_json: '"to":"Lakeside"}' } },
  { type: "content_block_stop", index: 2 },
  { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 30 } },
  { type: "message_stop" },
];

test("converts an OpenAI conversation with tool calls into Claude messages", () => {
  const req = toClaudeRequest({
    messages: [
      { role: "system", content: "You are RailCo's assistant." },
      { role: "user", content: "Trains to Lakeside?" },
      { role: "assistant", content: null, tool_calls: [{ id: "toolu_1", type: "function", function: { name: "search_trains", arguments: '{"to":"Lakeside"}' } }] },
      { role: "tool", tool_call_id: "toolu_1", content: '{"trains":[]}' },
    ],
    tools: [{ type: "function", function: { name: "search_trains", description: "Search", parameters: { type: "object", properties: { to: { type: "string" } } } } }],
  });
  assert.equal(req.system, "You are RailCo's assistant.");
  assert.deepEqual(req.messages.map((m) => m.role), ["user", "assistant", "user"]);
  assert.deepEqual(req.messages[1].content[0], { type: "tool_use", id: "toolu_1", name: "search_trains", input: { to: "Lakeside" } });
  assert.equal(req.messages[2].content[0].type, "tool_result");
  assert.equal(req.messages[2].content[0].tool_use_id, "toolu_1");
  assert.equal(req.tools[0].input_schema.properties.to.type, "string");
});

test("tool ids are made safe for Claude", () => {
  assert.equal(safeToolId("call:abc/1", 1), "call_abc_1");
  assert.equal(safeToolId("", 7), "call_7");
});

test("streams text, hides thinking, and sends each tool call once it is complete", async () => {
  const chunks = await collect(streamAsOpenAI(events(TOOL_TURN)));
  const text = chunks.map((c) => c.choices[0].delta.content || "").join("");
  assert.equal(text, "Let me search.");
  assert.ok(!JSON.stringify(chunks).includes("secret plan"));
  const calls = chunks.flatMap((c) => c.choices[0].delta.tool_calls || []);
  assert.equal(calls.length, 1);
  assert.deepEqual(JSON.parse(calls[0].function.arguments), { from: "Northport", to: "Lakeside" });
  const last = chunks.at(-1);
  assert.equal(last.choices[0].finish_reason, "tool_calls");
  assert.equal(last.usage.prompt_tokens, 50);
  assert.equal(last.model, "claude-opus-5-5");
});

test("a tool call cut off by max_tokens is dropped, not passed on", async () => {
  const cut = [
    TOOL_TURN[0],
    { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "toolu_2", name: "book_ticket", input: {} } },
    { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: '{"passengers":' } },
    { type: "message_delta", delta: { stop_reason: "max_tokens" }, usage: { output_tokens: 4096 } },
  ];
  const chunks = await collect(streamAsOpenAI(events(cut)));
  assert.equal(chunks.flatMap((c) => c.choices[0].delta.tool_calls || []).length, 0);
  assert.equal(chunks.at(-1).choices[0].finish_reason, "length");
});

test("a refusal ends with a polite message", async () => {
  const chunks = await collect(streamAsOpenAI(events([TOOL_TURN[0], { type: "message_delta", delta: { stop_reason: "refusal" } }])));
  assert.match(chunks.map((c) => c.choices[0].delta.content || "").join(""), /can't help/);
  assert.equal(chunks.at(-1).choices[0].finish_reason, "content_filter");
});

function chatRequest(body, origin = "https://railco.example") {
  return new Request("https://railco.example/api/llm/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify(body),
  });
}

test("handleChat calls Claude with the site's settings and streams OpenAI-style SSE", async () => {
  let sent;
  const client = { beta: { messages: { stream: (p) => { sent = p; return events(TOOL_TURN); } } } };
  const env = { CLAUDE_MODEL: "claude-opus-5-5", CLAUDE_EFFORT: "low", MAX_TOKENS: "2048" };
  const res = await handleChat(chatRequest({ model: "ignored/model", stream: true, messages: [{ role: "user", content: "hi" }], tools: [] }), env, { client });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "https://railco.example");
  const body = await res.text();
  assert.match(body, /^data: /);
  assert.match(body, /data: \[DONE\]/);
  assert.equal(sent.model, "claude-opus-5-5");
  assert.equal(sent.max_tokens, 2048);
  assert.deepEqual(sent.output_config, { effort: "low" });
  assert.equal(sent.fallbacks, "default");
  assert.ok(!("temperature" in sent) && !("thinking" in sent));
});

test("handleChat refuses other websites, too-fast visitors, and a missing key", async () => {
  const client = { beta: { messages: { stream: () => events(TOOL_TURN) } } };
  const body = { messages: [{ role: "user", content: "hi" }] };
  const other = await handleChat(chatRequest(body, "https://evil.example"), {}, { client });
  assert.equal(other.status, 403);

  const limited = await handleChat(chatRequest(body), { LLM_LIMIT: { limit: async () => ({ success: false }) } }, { client });
  assert.equal(limited.status, 429);
  assert.match(limited.headers.get("Content-Type"), /text\/plain/);
  assert.equal(limited.headers.get("Access-Control-Allow-Origin"), "https://railco.example");

  const nokey = await handleChat(chatRequest(body), {});
  assert.equal(nokey.status, 503);
});

test("handleChat answers the CORS preflight", async () => {
  const res = await handleChat(new Request("https://railco.example/api/llm/chat/completions", { method: "OPTIONS", headers: { Origin: "https://railco.example" } }), {});
  assert.equal(res.status, 204);
  assert.match(res.headers.get("Access-Control-Allow-Methods"), /POST/);
});

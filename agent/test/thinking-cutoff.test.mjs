// A reply whose thinking used up the output limit just as a tool call began (a short, cut-off call) is retried once with
// more room, instead of handing the agent a cut-off call and "split the file" (pixel4a-lab US0234, 2026-12-09).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { OpenAIProvider } from "../dist/providers/openai.js";

function fake(replies) {
  const seen = [];
  const srv = createServer((req, res) => {
    let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => {
      if (req.method !== "POST" || !b) { res.writeHead(404); res.end(); return; }   // /props and other probes
      seen.push(JSON.parse(b));
      const r = replies[Math.min(seen.length - 1, replies.length - 1)];
      res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(r));
    });
  });
  return { srv, seen };
}
const reply = (finish, reasoning, args) => ({ choices: [{ finish_reason: finish, message: { content: "", reasoning_content: reasoning, tool_calls: [{ id: "c1", type: "function", function: { name: "write_file", arguments: args } }] } }], usage: { prompt_tokens: 10, completion_tokens: 8192 } });

test("thinking cut-off: a short tool call cut by the limit after long thinking is retried with more room", async (t) => {
  const { srv, seen } = fake([reply("length", "x".repeat(30000), '{"path": "scripts/gen.mjs", "content": "imp'), reply("tool_calls", "short", '{"path":"a","content":"b"}')]);
  await new Promise((r) => srv.listen(0, "127.0.0.1", r)); t.after(() => srv.close());
  const p = new OpenAIProvider({ baseUrl: `http://127.0.0.1:${srv.address().port}/v1`, model: "m", maxOutputTokens: 8192 });
  const r = await p.chat({ messages: [{ role: "user", content: "go" }], stream: false });
  assert.equal(seen.length, 2, "retried once");
  assert.ok(seen[1].max_tokens > seen[0].max_tokens, `more room: ${seen[0].max_tokens} → ${seen[1].max_tokens}`);
  assert.equal(r.finishReason, "tool_calls");
});

test("thinking cut-off: a big write cut by the limit is not retried (splitting is the right advice there)", async (t) => {
  const { srv, seen } = fake([reply("length", "short thinking", '{"path":"a","content":"' + "y".repeat(20000))]);
  await new Promise((r) => srv.listen(0, "127.0.0.1", r)); t.after(() => srv.close());
  const p = new OpenAIProvider({ baseUrl: `http://127.0.0.1:${srv.address().port}/v1`, model: "m", maxOutputTokens: 8192 });
  const r = await p.chat({ messages: [{ role: "user", content: "go" }], stream: false });
  assert.equal(seen.length, 1);
  assert.equal(r.finishReason, "length");
});

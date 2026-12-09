// A request in flight when the computer sleeps must fail at once on wake (as a retryable network error), not wait out its
// timeout on a dead connection: Node timers do not count sleep (PortalForge swarm, 2026-12-09: 4 agents idle after waking).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { OpenAIProvider, abortAfterSleep } from "../dist/providers/openai.js";

test("sleep watch: abortAfterSleep ends a hanging request with a retryable network error", async (t) => {
  const held = [];
  const srv = createServer((req, res) => { held.push(res); });   // accepts, never answers (a connection the server dropped)
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  t.after(() => { for (const r of held) r.destroy(); srv.close(); });
  const p = new OpenAIProvider({ baseUrl: `http://127.0.0.1:${srv.address().port}/v1`, model: "m", timeoutMs: 600_000 });
  const started = Date.now();
  const call = p.chat({ messages: [{ role: "user", content: "hi" }], stream: true }).then(() => null, (e) => e);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(abortAfterSleep(), 1, "one request in flight");
  const err = await call;
  assert.ok(err, "the request failed");
  assert.match(err.message, /slept/);
  assert.equal(err.kind, "network");
  assert.ok(err.retryable);
  assert.ok(Date.now() - started < 5_000, "it did not wait for the 600 s timeout");
  assert.equal(abortAfterSleep(), 0, "nothing left in flight");
});

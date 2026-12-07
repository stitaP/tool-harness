// Dynamic context window (context_window: auto) and edits that break parsing — DineFlow 2026-12-06.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "node:http";
import { parseLimitError, probeContextLimit, discoverContextLimit, knownContextLimit, setContextCacheDir } from "../dist/providers/context-limit.js";
import { OpenAIProvider } from "../dist/providers/openai.js";
import { parseError } from "../dist/tools/afteredit.js";
import { breaksParse } from "../dist/tools/files.js";

test("parseLimitError reads NVIDIA, vLLM and OpenAI style over-limit errors", () => {
  assert.deepEqual(parseLimitError('{"message":"Validation: Max tokens must not exceed 1048576, got 50000000","type":"Bad Request","code":400}'), { cap: 1048576 });
  assert.deepEqual(parseLimitError('{"message":"Invalid request","type":"Bad Request","code":400,"details":{"type":"context_length","limit":1048576,"actual":1048592}}'), { limit: 1048576 });
  assert.deepEqual(parseLimitError('{"error":{"message":"This model\'s maximum context length is 131072 tokens. However, you requested 1073741832 tokens"}}'), { limit: 131072 });
  assert.deepEqual(parseLimitError("nothing useful"), {});
});

test("probeContextLimit: gateway cap first, then the model's own window; a reply at the cap means the window is the cap", async () => {
  const calls = [];
  const nvidiaMistral = async (n) => { calls.push(n); return n > 1048576 ? { status: 400, body: '{"message":"Max tokens must not exceed 1048576, got ' + n + '"}' } : { status: 400, body: '{"details":{"type":"context_length","limit":1048576,"actual":1048592}}' }; };
  assert.equal(await probeContextLimit(nvidiaMistral), 1048576);
  assert.deepEqual(calls, [1 << 30, 1048576]);
  const nemotron = async (n) => n > 1048576 ? { status: 400, body: '{"message":"Max tokens must not exceed 1048576"}' } : { status: 200, body: '{"choices":[]}' };
  assert.equal(await probeContextLimit(nemotron), 1048576);
  assert.equal(await probeContextLimit(async () => ({ status: 200, body: "{}" })), 0, "an endpoint that never refuses tells nothing");
});

test("OpenAIProvider with context_window auto uses the endpoint's window (capped by context_budget) and caches it", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "ctxlimit-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  setContextCacheDir(home);
  let hits = 0;
  const srv = createServer((req, res) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => { hits++; const n = JSON.parse(b).max_tokens; res.writeHead(400, { "content-type": "application/json" }); res.end(n > 262144 ? '{"message":"Max tokens must not exceed 262144"}' : '{"details":{"type":"context_length","limit":200000}}'); }); });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  t.after(() => srv.close());
  // a "remote" base URL that still reaches the test server: discoverContextLimit is called directly for it
  const base = `http://127.0.0.1:${srv.address().port}/v1`;
  assert.equal(await discoverContextLimit({ baseUrl: base, model: "m" }), 200000);
  assert.equal(knownContextLimit(base, "m"), 200000);
  assert.equal(await discoverContextLimit({ baseUrl: base, model: "m" }), 200000);
  assert.equal(hits, 2, "the second call is served from the cache");
  assert.match(readFileSync(join(home, "context-limits.json"), "utf8"), /200000/);
  const p = new OpenAIProvider({ baseUrl: base, model: "m", contextWindow: 32768, contextAuto: true, contextBudget: 131072 });
  assert.equal(p.contextWindow, 131072, "the found window, capped by the budget");
  const q = new OpenAIProvider({ baseUrl: base, model: "m", contextAuto: true });
  assert.equal(q.contextWindow, 200000);
  const fixed = new OpenAIProvider({ baseUrl: base, model: "m", contextWindow: 32768 });
  assert.equal(fixed.contextWindow, 32768, "a number in the config is kept as it is");
});

const ROUTES = `import { a } from './a.ts';\nimport { registerRiderRoutes } from './rider.ts';\nexport function routes(x: number): number {\n  return registerRiderRoutes(x) + a;\n}\n`;

test("parseError: a duplicate import in a .ts file (which node --check misses) is named with its line", () => {
  assert.equal(parseError(ROUTES, "/p/src/index.ts"), null);
  const dup = ROUTES.replace("import { registerRiderRoutes } from './rider.ts';\n", "import { registerRiderRoutes } from './rider.ts';\nimport { registerRiderRoutes } from './rider.ts';\n");
  assert.match(parseError(dup, "/p/src/index.ts"), /index\.ts:3: SyntaxError: Identifier 'registerRiderRoutes' has already been declared/);
  assert.match(parseError("const x = ;\n", "/p/a.mjs"), /a\.mjs:1: SyntaxError/);
  assert.equal(parseError("not code at all ((", "/p/readme.md"), null, "only JS/TS are checked");
});

test("breaksParse: an edit that makes a parsing file stop parsing is refused; a file that was already broken may be fixed step by step", () => {
  const ctx = { cwd: "/p", rt: { cfg: { data: { agent: {} } } } };
  const dup = ROUTES.replace("import { a }", "import { registerRiderRoutes } from './x.ts';\nimport { a }");
  assert.match(breaksParse(ROUTES, dup, "/p/src/index.ts", ctx), /would break src\/index\.ts so it no longer parses[\s\S]*already been declared[\s\S]*No changes were written/);
  assert.equal(breaksParse(ROUTES, ROUTES + "export const y = 2;\n", "/p/src/index.ts", ctx), null);
  assert.equal(breaksParse("const = broken", "const = still broken", "/p/a.ts", ctx), null, "already broken before the edit: not blocked");
  assert.equal(breaksParse(ROUTES, dup, "/p/src/index.ts", { ...ctx, rt: { cfg: { data: { agent: { refuse_parse_errors: false } } } } }), null);
});

test("patch tool: the duplicate-import edit is not written", async (t) => {
  const { patchTool } = await import("../dist/tools/files.js");
  const d = mkdtempSync(join(tmpdir(), "parsepatch-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  writeFileSync(join(d, "index.ts"), ROUTES);
  const ctx = { cwd: d, session: { id: "s", source: "kanban" }, toolCallId: "c", rt: { cfg: { data: { agent: { diagnostics_after_edit: false }, security: { blocked_paths: [], protected_paths: [] }, kanban: {} } }, kanban: { list: () => [], listAll: () => [] }, checkpoints: { take() {} }, checkpointRoot: () => d } };
  const out = await patchTool.handler({ path: "index.ts", old_string: "import { a } from './a.ts';", new_string: "import { a } from './a.ts';\nimport { registerRiderRoutes } from './rider.ts';" }, ctx);
  assert.match(out, /^error: this edit would break index\.ts/);
  assert.equal(readFileSync(join(d, "index.ts"), "utf8"), ROUTES);
});

test("context_window auto with a budget: before the endpoint has said its window, the budget is used, not 32k", async () => {
  const { OpenAIProvider } = await import("../dist/providers/openai.js");
  const p = new OpenAIProvider({ model: "unprobed/model-a", baseUrl: "http://203.0.113.9/v1", contextAuto: true, contextBudget: 400000 });
  assert.equal(p.contextWindow, 400000);
  const fixed = new OpenAIProvider({ model: "unprobed/model-b", baseUrl: "http://203.0.113.9/v1" });
  assert.equal(fixed.contextWindow, 32768);
  const noBudget = new OpenAIProvider({ model: "unprobed/model-c", baseUrl: "http://203.0.113.9/v1", contextAuto: true });
  assert.equal(noBudget.contextWindow, 32768);
});

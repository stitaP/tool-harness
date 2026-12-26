import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { setup, dist } from "./helpers.mjs";

const { PROVIDERS, connectProvider, forgetProvider, listProviderModels, listProviders, explainFailure } = await import(dist("server/provider-catalog.js"));

test("a new user starts with no keys, and a key is saved only in their profile, only after the service accepts it", async () => {
  const t = await setup(), other = await setup();
  const asked = [];
  const srv = createServer((q, r) => { let b = ""; q.on("data", (c) => b += c).on("end", () => {
    asked.push(q.headers.authorization);
    const say = (s, o) => { r.writeHead(s, { "content-type": "application/json" }); r.end(JSON.stringify(o)); };
    if (q.url.endsWith("/models")) return say(200, { data: [{ id: "models/chat-b" }, { id: "text-embedding-1" }, { id: "models/chat-a" }] });
    if (q.headers.authorization !== "Bearer good-key-0123456789") return say(401, { error: { message: "Invalid API key" } });
    if (JSON.parse(b).model === "busy") return say(429, { error: { message: "slow down" } });
    say(200, { choices: [{ message: { content: "OK" } }], usage: { prompt_tokens: 5, completion_tokens: 1 } });
  }); }).listen(0, "127.0.0.1");
  await new Promise((r) => srv.once("listening", r));
  const p = PROVIDERS.find((x) => x.id === "gemini"), was = p.base_url, envs = PROVIDERS.map((x) => [x.env, process.env[x.env]]);
  for (const [k] of envs) delete process.env[k];
  p.base_url = `http://127.0.0.1:${srv.address().port}/v1`;
  const env = () => existsSync(join(t.home, ".env")) ? readFileSync(join(t.home, ".env"), "utf8") : "";
  try {
    assert.equal(listProviders(t.rt).providers.filter((x) => x.has_key).length, 0);
    await assert.rejects(connectProvider(t.rt, { id: "gemini" }), /Paste your Google Gemini key first/);
    await assert.rejects(connectProvider(t.rt, { id: "gemini", api_key: "nvapi-0123456789" }), /key for NVIDIA/);

    const bad = await connectProvider(t.rt, { id: "gemini", api_key: "wrong-key-000000", model: "chat-a", use: "main" });
    assert.equal(bad.ok, false); assert.match(bad.message, /did not accept this key/);
    assert.doesNotMatch(env(), /wrong-key/, "a refused key is never stored");
    assert.notEqual(t.rt.cfg.data.model.name, "chat-a", "a refused key does not change the main model");

    const busy = await connectProvider(t.rt, { id: "gemini", api_key: "good-key-0123456789", model: "busy" });
    assert.match(busy.message, /reached Google Gemini's limit/);

    const good = await connectProvider(t.rt, { id: "gemini", api_key: "good-key-0123456789", model: "chat-a", use: "agent", agent_name: "writer", strengths: ["docs"] });
    assert.equal(good.ok, true); assert.match(good.message, /It works/);
    assert.doesNotMatch(JSON.stringify([good, listProviders(t.rt)]), /good-key/, "a key is never sent back to the screen");
    assert.match(env(), /GEMINI_API_KEY=.*good-key/);
    const ag = t.rt.cfg.data.agents.writer;
    assert.equal(ag.model.api_key_env, "GEMINI_API_KEY"); assert.equal(ag.model.context_window, p.context_window); assert.equal(ag.swarm.max_parallel, 1);
    assert.doesNotMatch(JSON.stringify(t.rt.cfg.data), /good-key/, "the settings hold the key's name, not the key");

    assert.equal(listProviders(other.rt).providers.filter((x) => x.has_key).length, 0, "another user's profile does not get the key");
    assert.deepEqual((await listProviderModels(t.rt, "gemini")).models, ["chat-a", "chat-b"]);
    assert.ok(asked.every((a) => !/undefined/.test(a ?? "")));

    forgetProvider(t.rt, "gemini");
    assert.doesNotMatch(env(), /good-key/);
    assert.equal(listProviders(t.rt).providers.find((x) => x.id === "gemini").has_key, false);
  } finally { p.base_url = was; for (const [k, v] of envs) if (v !== undefined) process.env[k] = v; srv.close(); srv.closeAllConnections(); await t.close(); await other.close(); }
});

test("every service in the list is complete, and its errors say what to do", () => {
  for (const p of PROVIDERS) {
    assert.match(p.base_url, /^https:/); assert.match(p.key_url, /^https:/);
    if (p.plan === "free") assert.ok(p.model && p.source && p.proof, `${p.id}: a free plan needs a model and its official page`);
  }
  assert.equal(new Set(PROVIDERS.map((p) => p.env)).size, PROVIDERS.length);
  const g = PROVIDERS.find((p) => p.id === "groq");
  assert.match(explainFailure(g, 402, "", "m"), /payment method/);
  assert.match(explainFailure(g, 404, "", "m"), /no model called "m"/);
});

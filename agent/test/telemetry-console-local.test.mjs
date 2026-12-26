import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { setup, dist, story } from "./helpers.mjs";

const { launchChromium, hasChromium } = await import(new URL("../dist/util/launch.js", import.meta.url).href);
let chromium = null;
try { chromium = createRequire(import.meta.url)("playwright-core").chromium; if (!hasChromium(chromium)) chromium = null; } catch { chromium = null; }

async function withMockOpenAI(fn) {
  const srv = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = raw ? JSON.parse(raw) : {};
      res.writeHead(200, { "content-type": "application/json" });
      if (req.url?.includes("/decisions")) {
        res.end(JSON.stringify({
          id: "dec-test-1",
          model: body.model,
          decisions: { is_urgent: true, department: "billing", frustration: "Frustrated" },
        }));
        return;
      }
      res.end(JSON.stringify({
        id: "chatcmpl-test-1",
        model: body.model || "nvidia/mock-model",
        choices: [{
          index: 0,
          message: { role: "assistant", content: "NVIDIA & OpenRouter connection verified." },
          finish_reason: "stop",
        }],
        usage: {
          prompt_tokens: 120,
          prompt_tokens_details: { cached_tokens: 40 },
          completion_tokens: 32,
          total_tokens: 152,
        },
        timings: { predicted_per_second: 64.5, prompt_per_second: 480.0, prompt_n: 80, cache_n: 40, predicted_n: 32 },
      }));
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const addr = srv.address();
  const baseUrl = `http://127.0.0.1:${addr.port}/v1`;
  try { return await fn(baseUrl, `http://127.0.0.1:${addr.port}`); } finally { srv.closeAllConnections?.(); await new Promise((r) => srv.close(r)); }
}

test("provider console: parses NVIDIA Python SDK, NVIDIA curl, OpenRouter curl and OpenRouter fetch", async () => {
  const { parseProviderSnippet } = await import(dist("server/provider-console.js"));

  const nvPy = `from openai import OpenAI
client = OpenAI(
  base_url = "https://integrate.api.nvidia.com/v1",
  api_key = "nvapi-secret-demo-123"
)
completion = client.chat.completions.create(
  model="qwen/qwen2.5-coder-32b-instruct",
  messages=[{"role":"user","content":"Hello Qwen"}],
  temperature=0.2,
  max_tokens=1024
)`;
  const p1 = parseProviderSnippet(nvPy);
  assert.equal(p1.provider_kind, "nvidia");
  assert.equal(p1.base_url, "https://integrate.api.nvidia.com/v1");
  assert.equal(p1.model, "qwen/qwen2.5-coder-32b-instruct");
  assert.equal(p1.api_key, "nvapi-secret-demo-123");
  assert.equal(p1.api_key_env_suggested, "NV_KEY_QWEN2_5_CODER_32B_");
  assert.equal(p1.temperature, 0.2);
  assert.equal(p1.max_tokens, 1024);

  const orJs = `fetch("https://openrouter.ai/api/v1/chat/completions", {
  method: "POST",
  headers: { "Authorization": "Bearer sk-or-v1-test999", "HTTP-Referer": "https://stitap.local" },
  body: JSON.stringify({ model: "qwen/qwen3-coder:free", messages: [{ role: "user", content: "Ping router" }] })
});`;
  const p2 = parseProviderSnippet(orJs);
  assert.equal(p2.provider_kind, "openrouter");
  assert.equal(p2.base_url, "https://openrouter.ai/api/v1");
  assert.equal(p2.model, "qwen/qwen3-coder:free");
  assert.equal(p2.api_key, "sk-or-v1-test999");
  assert.equal(p2.api_key_env_suggested, "OPENROUTER_API_KEY");

  const orDecisions = `curl https://openrouter.ai/api/alpha/decisions \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer $OPENROUTER_API_KEY" \\
  -d '{
    "model": "antdigital/lingdt-decision-fast-1.0:free",
    "state": "Help! My payouts have been failing for 3 days.",
    "questions": {
      "is_urgent": { "type": "noul", "instructions": "Does this message convey urgency?" }
    }
  }'`;
  const p3 = parseProviderSnippet(orDecisions);
  assert.equal(p3.provider_kind, "openrouter");
  assert.equal(p3.endpoint_url, "https://openrouter.ai/api/alpha/decisions");
  assert.equal(p3.base_url, "https://openrouter.ai/api/v1");
  assert.equal(p3.model, "antdigital/lingdt-decision-fast-1.0:free");
  assert.equal(p3.api_key_env_suggested, "OPENROUTER_API_KEY");
  assert.equal(p3.raw_payload.state, "Help! My payouts have been failing for 3 days.");
  assert.ok(p3.raw_payload.questions.is_urgent);
});

test("HTTP console, telemetry incalls/outcalls, consumption/generation rates, local Qwen discovery & tokenizer", async () => {
  const t = await setup();
  const { startServer } = await import(dist("server/http.js"));
  const h = await startServer(t.rt, { port: 0 });
  const hdrs = { "content-type": "application/json", "x-stitap-token": h.token };
  try {
    await withMockOpenAI(async (mockV1) => {
      // 1. Execute provider console with NVIDIA/OpenRouter-style snippet pointed at mock endpoint
      const execRes = await fetch(`${h.url}/api/providers/execute`, {
        method: "POST",
        headers: hdrs,
        body: JSON.stringify({
          base_url: mockV1,
          model: "qwen/qwen3-coder-480b-a35b-instruct",
          api_key_env: "NVIDIA_API_KEY",
          api_key: "nvapi-test-token-value",
          save_secret: true,
          apply_mode: "agent",
          agent_name: "nv-coder",
          swarm_enabled: true,
          strengths: ["backend", "ui"],
          max_parallel: 2,
          prompt: "Check readiness",
        }),
      }).then((r) => r.json());
      assert.equal(execRes.ok, true);
      assert.equal(execRes.probe.reply, "NVIDIA & OpenRouter connection verified.");
      assert.equal(execRes.has_key, true);
      assert.equal(execRes.applied.target, "agent");
      assert.equal(execRes.applied.name, "nv-coder");
      assert.ok(readFileSync(join(t.home, ".env"), "utf8").includes("NVIDIA_API_KEY="));

      // 2. Hit OpenAI-compatible inbound endpoint to verify incalls + outcalls + rates
      t.mock.script([{ content: "Inbound response ready.", usage: { input: 60, output: 15, cached: 10 }, timings: { genTps: 45, promptTps: 300 } }]);
      const chatRes = await fetch(`${h.url}/v1/chat/completions`, {
        method: "POST",
        headers: hdrs,
        body: JSON.stringify({ model: "mock", messages: [{ role: "user", content: "hi" }] }),
      }).then((r) => r.json());
      assert.equal(chatRes.choices[0].message.content, "Inbound response ready.");

      // 3. Verify /api/stats and /api/telemetry contain generation, consumption, outcalls, incalls
      const stats = await fetch(`${h.url}/api/stats`, { headers: hdrs }).then((r) => r.json());
      assert.ok(stats.telemetry.totals.outcalls >= 2);
      assert.ok(stats.telemetry.totals.outcalls_ok >= 2);
      assert.ok(stats.telemetry.totals.incalls_total >= 3);
      assert.ok(stats.telemetry.totals.incalls_inbound >= 1);
      assert.ok(stats.telemetry.totals.incalls_responses >= 2);
      assert.ok(stats.generation.tps > 0);
      assert.ok(stats.consumption.tps > 0);

      const tel = await fetch(`${h.url}/api/telemetry`, { headers: hdrs }).then((r) => r.json());
      assert.ok(tel.models.some((m) => m.model === "qwen/qwen3-coder-480b-a35b-instruct"));

      // 4. Reset telemetry
      await fetch(`${h.url}/api/telemetry/reset`, { method: "POST", headers: hdrs, body: "{}" });
      const afterReset = await fetch(`${h.url}/api/telemetry`, { headers: hdrs }).then((r) => r.json());
      assert.equal(afterReset.totals.outcalls, 0);
      assert.equal(afterReset.totals.incalls_total, 0);
    });

    // 5. Local Qwen model discovery + tokenizer inspector + functioning endpoint
    const ggufDir = mkdtempSync(join(tmpdir(), "gguf-"));
    writeFileSync(join(ggufDir, "Qwen3-Coder-30B-A3B-Instruct-Q4_K_M.gguf"), "GGUF-stub");
    const lm = await fetch(`${h.url}/api/local/models?dir=${encodeURIComponent(ggufDir)}`, { headers: hdrs }).then((r) => r.json());
    assert.ok(lm.models.length >= 1);
    const q = lm.models.find((m) => m.name === "Qwen3-Coder-30B-A3B-Instruct-Q4_K_M.gguf");
    assert.ok(q);
    assert.equal(q.family, "qwen3-coder");
    assert.equal(q.tokenizer.family, "qwen3-coder");
    assert.match(q.tokenizer.template_file || "", /Qwen3-Coder\.jinja$/);
    assert.doesNotMatch(q.tokenizer.template_file || "", /colibri-models/);

    const tok = await fetch(`${h.url}/api/local/tokenize`, {
      method: "POST",
      headers: hdrs,
      body: JSON.stringify({ model: "Qwen3-Coder-30B", text: "<|im_start|>user\nHello Qwen!<|im_end|>" }),
    }).then((r) => r.json());
    assert.ok(tok.count >= 5);
    assert.equal(tok.tokens[0].piece, "<|im_start|>");

    const func = await fetch(`${h.url}/api/agent/functioning`, { headers: hdrs }).then((r) => r.json());
    assert.ok(func.main_model?.name);
    assert.ok(Array.isArray(func.sessions_recent));
  } finally {
    await h.close();
    await t.close();
  }
});

test("Studio UI: exhaustive end-to-end click-through across every panel, Studio tab, API Console, Functioning, Local Qwen & mobile layout", { skip: !chromium && "Chromium is not installed", timeout: 90000 }, async () => {
  const t = await setup();
  story(t.rt.kanban, { title: "OpenRouter Swarm task", cwd: t.work });
  const { startServer } = await import(dist("server/http.js"));
  const h = await startServer(t.rt, { port: 0 });
  const br = await launchChromium(chromium, { headless: true, executablePath: process.env.TEST_CHROME });
  try {
    await withMockOpenAI(async (mockV1, mockRoot) => {
      const pg = await br.newPage({ viewport: { width: 1440, height: 900 } });
      const errs = [];
      const badResponses = [];
      pg.on("pageerror", (e) => errs.push(`pageerror: ${e.message}`));
      pg.on("console", (m) => m.type() === "error" && errs.push(`console.error: ${m.text()}`));
      pg.on("response", (res) => {
        if (res.status() >= 500) badResponses.push(`${res.status()} ${res.url()}`);
      });

      await pg.goto(h.url);
      await pg.waitForSelector("#stConsume", { timeout: 10000 });
      await pg.waitForSelector("#stCalls", { timeout: 10000 });

      // 1. Right panel shortcuts -> each opens its Studio tab and Close dismisses cleanly
      await pg.click("#sbOpenConsole");
      await pg.waitForSelector("[data-svc=openrouter]", { timeout: 8000 });
      await pg.click("#settingsClose");
      await pg.click("#sbOpenFunc");
      await pg.waitForSelector("#fnStartBtn", { timeout: 8000 });
      await pg.click("#settingsClose");
      await pg.click("#sbOpenLocal");
      await pg.waitForSelector("#locTokBtn", { timeout: 8000 });
      await pg.click("#settingsClose");
      await pg.click("#sbOpenStats");
      await pg.waitForSelector("#stStats:not([hidden])", { timeout: 8000 });

      // 2. API Console: save dedicated OPENROUTER_API_KEY, run OpenRouter Alpha Decisions snippet & add/start Swarm agent
      await pg.click('.stabs button[data-st="console"]');
      await pg.waitForSelector("[data-svc=nvidia]", { timeout: 8000 });
      await pg.click("[data-svc=nvidia]");
      await pg.click("#svcGo");
      await pg.waitForFunction(() => /Paste your NVIDIA key first/.test(document.querySelector("#svcOut")?.textContent ?? ""), null, { timeout: 8000 });
      await pg.click("#pcAdvanced > summary");
      // the sample is always the chosen service's own, in every language, and reads back as the same request
      for (const [id, host, env] of [["nvidia", "integrate.api.nvidia.com", "NVIDIA_API_KEY"], ["groq", "api.groq.com", "GROQ_API_KEY"], ["gemini", "generativelanguage.googleapis.com", "GEMINI_API_KEY"]]) {
        await pg.click(`[data-svc=${id}]`);
        await pg.waitForFunction((x) => document.querySelector("#pcBaseUrl").value.includes(x), host, { timeout: 8000 });
        for (const n of [1, 2, 3]) {
          await pg.click(`#pcPresets .chip:nth-child(${n})`);
          const code = await pg.$eval("#pcSnippet", (e) => e.value), model = await pg.$eval("#pcModel", (e) => e.value);
          assert.ok(code.includes(host) && code.includes(env) && code.includes(model) && !/openrouter/i.test(code), `${id} sample ${n}: ${code}`);
          const back = await pg.evaluate((snippet) => api("api/providers/parse", { method: "POST", body: JSON.stringify({ snippet }) }), code);
          assert.equal(back.model, model); assert.ok(back.endpoint_url.includes(host) && back.endpoint_url.endsWith("/chat/completions"), back.endpoint_url);
          assert.equal(back.api_key_placeholder, true); if (id !== "nvidia") assert.equal(back.api_key_env_suggested, env);
        }
      }
      await pg.click("[data-svc=openrouter]");
      await pg.waitForFunction(() => /openrouter/.test(document.querySelector("#pcBaseUrl").value), null, { timeout: 8000 });
      await pg.fill("#pcRawJson", JSON.stringify({ model: "decider", state: "Help!", questions: { department: { type: "choice" } } }));
      await pg.fill("#pcEndpointUrl", `${mockRoot}/api/alpha/decisions`);
      await pg.click("#pcExecTest");
      await pg.waitForFunction(() => /"department":\s*"billing"/.test(document.querySelector("#pcOut")?.textContent ?? ""), null, { timeout: 10000 });
      await pg.click("#pcPresets .chip:nth-child(3)");
      assert.match(await pg.$eval("#pcBaseUrl", (el) => el.value), /openrouter\.ai/);

      await pg.fill("#pcBaseUrl", mockV1);
      await pg.fill("#pcEndpointUrl", `${mockV1}/chat/completions`);
      await pg.fill("#pcModel", "qwen/qwen3-coder-480b-a35b-instruct");
      await pg.fill("#pcKeyEnv", "NVIDIA_API_KEY");
      await pg.fill("#pcApiKey", "nvapi-ui-e2e-test-key");
      await pg.click("#pcExecTest");
      await pg.waitForFunction(() => /verified/i.test(document.querySelector("#pcOut")?.textContent ?? ""), null, { timeout: 10000 });
      assert.match(await pg.$eval("#pcMeta", (el) => el.textContent), /gen .* tok\/s · consume .* tok\/s/);

      await pg.fill("#pcAgentName", "ui-qwen-coder");
      await pg.check("#pcSwarmEn");
      await pg.click("#pcExecSwarm");
      await pg.waitForFunction(() => /Saved agent "ui-qwen-coder"/.test(document.querySelector("#pcMsg")?.textContent ?? ""), null, { timeout: 10000 });
      await pg.click("#pcExecStartSwarm");
      await pg.waitForFunction(() => /Swarm STARTED/.test(document.querySelector("#pcMsg")?.textContent ?? ""), null, { timeout: 10000 });
      await fetch(`${h.url}/api/swarm/stop`, { method: "POST", headers: { "x-stitap-token": h.token }, body: "{}" });

      // 3. Stats & APIs: verify telemetry table updated with outcalls/incalls & no [object Object]
      await pg.click("#pcGoStats");
      await pg.waitForFunction(() => /ui-qwen-coder|qwen3-coder-480b/.test(document.querySelector("#stStats")?.textContent ?? ""), null, { timeout: 8000 });
      const statsText = await pg.$eval("#stStats", (el) => el.textContent);
      assert.doesNotMatch(statsText, /\[object Object\]/);
      await pg.click("#telRefresh");
      await pg.waitForSelector("#telReset", { timeout: 8000 });

      // 4. Local Qwen tab: verify TokenWing Jinja selected (not colibri-models), tokenizer inspector renders chips
      await pg.click("#telGoLocal");
      await pg.waitForSelector("#locTokBtn", { timeout: 8000 });
      const localText = await pg.$eval("#stLocal", (el) => el.textContent);
      assert.doesNotMatch(localText, /\[object Object\]/);
      assert.doesNotMatch(await pg.$eval("#locTpl", (el) => el.value), /colibri-models/);
      await pg.click("#locTokBtn");
      await pg.waitForFunction(() => document.querySelectorAll("#locTokOut .tok-chip").length >= 5, null, { timeout: 8000 });
      await pg.click("#locRefresh");
      await pg.waitForSelector("#locEngine", { timeout: 8000 });

      // 5. Agents, Swarm, Tools, General, Benchmarks tabs
      await pg.click('.stabs button[data-st="agents"]');
      await pg.waitForFunction(() => /ui-qwen-coder/.test(document.querySelector("#stAgents")?.textContent ?? ""), null, { timeout: 8000 });
      await pg.click('.stabs button[data-st="swarm"]');
      await pg.waitForFunction(() => /ui-qwen-coder/.test(document.querySelector("#stSwarm")?.textContent ?? ""), null, { timeout: 8000 });
      await pg.click('.stabs button[data-st="tools"]');
      await pg.waitForSelector("#toolFilter", { timeout: 8000 });
      await pg.fill("#toolFilter", "terminal");
      await pg.click('.stabs button[data-st="general"]');
      await pg.waitForSelector("#genSave", { timeout: 8000 });
      await pg.click('.stabs button[data-st="bench"]');
      await pg.waitForSelector("#stBench", { timeout: 8000 });

      // 6. Functioning tab: start a real prompt session & confirm modal closes into chat
      await pg.click('.stabs button[data-st="functioning"]');
      await pg.waitForSelector("#fnStartBtn", { timeout: 8000 });
      const fnText = await pg.$eval("#stFunctioning", (el) => el.textContent);
      assert.doesNotMatch(fnText, /\[object Object\]/);
      t.mock.script([{ content: "Started cleanly from Functioning tab." }]);
      await pg.fill("#fnPrompt", "Say hi from Functioning tab");
      await pg.click("#fnStartBtn");
      await pg.waitForFunction(() => !document.querySelector("#settings")?.classList.contains("on"), null, { timeout: 10000 });
      await pg.waitForFunction(() => /Say hi from Functioning tab/.test(document.querySelector("#msgs")?.textContent ?? ""), null, { timeout: 10000 });

      // 7. Left sidebar panes + Kanban board agents + topbar modals (CWD & Docs)
      for (const pane of ["skills", "mcp", "kanban", "rag", "chats"]) {
        await pg.click(`.tabs button[data-pane="${pane}"]`);
      }
      await pg.click('.tabs button[data-pane="kanban"]');
      await pg.waitForSelector("#kbSideUseFree", { timeout: 5000 });
      await pg.click("#kbOpen");
      await pg.waitForSelector("#kb.on #kbAgentsBar", { timeout: 8000 });
      await pg.click('#kbAgentsBar input[data-bd-agent="ui-qwen-coder"]');
      await pg.click("#kbFreeToggle");
      await pg.click("#kbAssignModelsBtn");
      await pg.waitForFunction(() => /ui-qwen-coder|default/.test(document.querySelector("#kbBody")?.textContent ?? ""), null, { timeout: 8000 });
      await pg.click("#kbBody .kbrow, #kbBody .kbcard");
      await pg.waitForSelector("#kbStoryAgent", { timeout: 5000 });
      await pg.click("#kbClose");
      await pg.click('.tabs button[data-pane="chats"]');

      await pg.click("#cwdBtn");
      await pg.waitForSelector("#folders.on", { timeout: 5000 });
      await pg.click("#fdClose");
      await pg.click("#docsBtn");
      await pg.waitForSelector("#docv.on", { timeout: 5000 });
      await pg.click("#dvClose");

      // 8. Responsive mobile layout sanity check (no horizontal overflow, drawers toggle cleanly)
      await pg.setViewportSize({ width: 390, height: 844 });
      await pg.click("#menuBtn");
      await pg.waitForSelector("#left.open", { timeout: 5000 });
      await pg.click("#scrim", { position: { x: 370, y: 200 } });
      await pg.waitForFunction(() => !document.querySelector("#left")?.classList.contains("open"), null, { timeout: 5000 });
      const overflow = await pg.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 2, `mobile horizontal overflow too large: ${overflow}px`);

      assert.deepEqual(badResponses, []);
      assert.deepEqual(errs, []);
    });
  } finally {
    await br.close();
    await h.close();
    await t.close();
  }
});

test("per-board agent selection, free unassigned agent routing, and model-to-userstory allocation", async () => {
  const multiCfg = `agents:
  coder-agent:
    model: { provider: openai, base_url: "https://integrate.api.nvidia.com/v1", name: "qwen/qwen3-coder-480b-a35b-instruct" }
    swarm: { strengths: [backend, ui], max_parallel: 2, enabled: true }
  fast-free-agent:
    model: { provider: openai, base_url: "https://openrouter.ai/api/v1", name: "antdigital/lingdt-decision-fast-1.0:free" }
    swarm: { strengths: [tests, docs], max_parallel: 2, enabled: true }
  busy-agent:
    model: { provider: openai, base_url: "https://openrouter.ai/api/v1", name: "deepseek/deepseek-r1" }
    swarm: { strengths: [backend, general], max_parallel: 2, enabled: true }
`;
  const t = await setup(multiCfg);
  const { startServer } = await import(dist("server/http.js"));
  const h = await startServer(t.rt, { port: 0 });
  const hdrs = { "content-type": "application/json", "x-stitap-token": h.token };
  try {
    const K = t.rt.kanban;
    const b1 = K.boards.active();
    const b2 = K.boards.create("Second Board", undefined, t.work);

    // Occupy busy-agent on Board 2 so coder-agent and fast-free-agent remain free/unassigned
    const busyCard = story(K, { title: "Ongoing server migration", board: b2.id, cwd: t.work });
    K.update(busyCard.id, { status: "running", assignee: "busy-agent" });

    // Create backend story & tests story on Board 1
    const cBackend = story(K, { title: "Build authentication API route", board: b1.id, cwd: t.work });
    const cTests = story(K, { title: "Write integration test suite docs", board: b1.id, cwd: t.work });

    // Select specific agents independently on Board 2 vs Board 1
    await fetch(`${h.url}/api/kanban/board-agents`, {
      method: "POST",
      headers: hdrs,
      body: JSON.stringify({ board: b2.id, agents: ["busy-agent"], use_free_agents: false, assign: false }),
    });
    assert.deepEqual(K.boards.get(b2.id).agents, ["busy-agent"]);

    // Use free unassigned agents + smart model allocation on Board 1
    const allocRes = await fetch(`${h.url}/api/kanban/board-agents`, {
      method: "POST",
      headers: hdrs,
      body: JSON.stringify({ board: b1.id, agents: ["coder-agent", "fast-free-agent"], use_free_agents: true, only_free: true, assign: true, reassign: true }),
    }).then((r) => r.json());

    assert.equal(allocRes.ok, true);
    assert.ok(allocRes.allocation.free_unassigned.includes("coder-agent"));
    assert.ok(allocRes.allocation.free_unassigned.includes("fast-free-agent"));
    assert.ok(!allocRes.allocation.free_unassigned.includes("busy-agent"));

    // Verify Tool Harness routed backend API story to coder-agent and test/docs story to fast-free-agent
    assert.equal(K.get(cBackend.key).assignee, "coder-agent");
    assert.equal(K.get(cTests.key).assignee, "fast-free-agent");

    // Verify per-story model override PATCH works
    const patchRes = await fetch(`${h.url}/api/kanban/card/${encodeURIComponent(cTests.key)}`, {
      method: "PATCH",
      headers: hdrs,
      body: JSON.stringify({ assignee: "coder-agent" }),
    }).then((r) => r.json());
    assert.equal(patchRes.ok, true);
    assert.equal(K.get(cTests.key).assignee, "coder-agent");

    // Verify /swarm interactive page renders KPIs, agent lanes, stories & telemetry table in Chromium without errors
    if (chromium) {
      const br = await launchChromium(chromium, { headless: true, executablePath: process.env.TEST_CHROME });
      try {
        const pg = await br.newPage({ viewport: { width: 1440, height: 900 } });
        const errs = [];
        pg.on("pageerror", (e) => errs.push(e.message));
        pg.on("console", (m) => m.type() === "error" && errs.push(m.text()));
        await pg.goto(`${h.url}/swarm`);
        await pg.waitForSelector("#lanes .agent", { timeout: 8000 });
        await pg.waitForFunction(() => /coder-agent/.test(document.querySelector("#storiesBody")?.textContent ?? ""), null, { timeout: 8000 });
        await pg.click("#btnAutoAssign");
        await pg.waitForSelector("#telBody", { timeout: 8000 });
        assert.deepEqual(errs, []);
      } finally {
        await br.close();
      }
    }
  } finally {
    await h.close();
    await t.close();
  }
});

test("provider console: an NVIDIA key saved at the top is used for pasted samples; a model's own key still wins", async () => {
  const { keyNameFor, saveProviderKeys } = await import(dist("server/provider-console.js")), t = await setup();
  try {
    const own = "NV_KEY_NEMOTRON_3_ULTRA_5", before = process.env.NVIDIA_API_KEY; delete process.env.NVIDIA_API_KEY;
    try {
      assert.equal(keyNameFor(t.rt, "nvidia", own), own);
      saveProviderKeys(t.rt, { NVIDIA_API_KEY: "nvapi-test-0000" });
      assert.equal(keyNameFor(t.rt, "nvidia", own), "NVIDIA_API_KEY"); assert.equal(keyNameFor(t.rt, "openrouter", "OPENROUTER_API_KEY"), "OPENROUTER_API_KEY");
      saveProviderKeys(t.rt, { [own]: "nvapi-own-0000" }); assert.equal(keyNameFor(t.rt, "nvidia", own), own);
    } finally { if (before !== undefined) process.env.NVIDIA_API_KEY = before; }
  } finally { await t.close?.(); await t.cleanup?.(); }
});

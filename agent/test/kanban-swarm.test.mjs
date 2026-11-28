import { test } from "node:test";
import assert from "node:assert/strict";
import { setup, dist, story } from "./helpers.mjs";

const cfg = `kanban:
  enforce_commit_keys: false
  workers: 30
agents:
  ui1:
    model: { name: mock }
    swarm: { strengths: [ui, general], max_parallel: 2 }
  be1:
    model: { name: mock }
    swarm: { strengths: [backend, ml], max_parallel: 1 }
  off1:
    model: { name: mock }
    swarm: { strengths: [docs], enabled: false }
`;

test("swarm: kindOf reads the card text", async () => {
  const { kindOf } = await import(dist("kanban/swarm.js"));
  assert.equal(kindOf({ title: "Pivot table screen with 3D chart" }), "ui");
  assert.equal(kindOf({ title: "Postgres database driver" }), "backend");
  assert.equal(kindOf({ title: "Random forest classifier on a sheet range" }), "ml");
  assert.equal(kindOf({ title: "End-to-end journey for checkout" }), "tests");
  assert.equal(kindOf({ title: "Write the Docusaurus guide" }), "docs");
  assert.equal(kindOf({ title: "Tidy names" }), "general");
});

test("swarm: the Manager assigns by strength and load, skips disabled agents, benches after 3 model errors, and ready() offers swarm cards", async () => {
  const t = await setup(cfg);
  try {
    const K = t.rt.kanban;
    const S = await import(dist("kanban/swarm.js"));
    const agents = S.swarmAgents(t.rt);
    assert.deepEqual(agents.map((a) => a.name).sort(), ["be1", "ui1"]);
    const ui = story(K, { title: "Dashboard screen", cwd: t.work });
    const be = story(K, { title: "SQL query engine", cwd: t.work });
    const doc = story(K, { title: "Write the docs guide", cwd: t.work });
    const mgr = new S.SwarmManager(t.rt, agents, t.work);
    assert.equal(mgr.assign(), 3);
    assert.equal(K.get(ui.key).assignee, "ui1");
    assert.equal(K.get(be.key).assignee, "be1");
    assert.equal(K.get(doc.key).assignee, "ui1");          // no docs agent enabled → a general agent
    assert.equal(mgr.assign(), 0);                         // already with healthy agents
    const ready = K.ready().map((c) => c.key);
    for (const c of [ui, be, doc]) assert.ok(ready.includes(c.key), `${c.key} offered to the swarm`);
    for (let i = 0; i < 3; i++) mgr.noteResult(K.get(be.key), false, true);
    assert.equal(agents.find((a) => a.name === "be1").healthy, false);
    assert.equal(mgr.assign(), 1);                         // be1's card moves to a healthy agent
    assert.equal(K.get(be.key).assignee, "ui1");
    const { readFileSync } = await import("node:fs");
    const log = readFileSync(mgr.log, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.ok(log.some((e) => e.type === "bench" && e.agent === "be1"));
  } finally { await t.close(); }
});

test("swarm: tick never runs more cards on an agent than its max_parallel", async () => {
  const t = await setup(cfg);
  try {
    const K = t.rt.kanban;
    for (let i = 0; i < 4; i++) K.update(story(K, { title: `SQL engine part ${i}`, cwd: t.work }).id, { assignee: "be1" });
    for (let i = 0; i < 4; i++) K.update(story(K, { title: `Chart screen ${i}`, cwd: t.work }).id, { assignee: "ui1" });
    await K.tick();
    const running = K.list("running");
    assert.equal(running.filter((c) => c.assignee === "be1").length, 1);
    assert.equal(running.filter((c) => c.assignee === "ui1").length, 2);
  } finally { for (const c of t.rt.kanban.list("running")) t.rt.kanban.update(c.id, { status: "ready" }); await t.close(); }
});

test("swarm: buildApps skips built and doc-less folders and stops at STOP-ALL", async () => {
  const t = await setup(cfg);
  try {
    const { mkdirSync, writeFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const S = await import(dist("kanban/swarm.js"));
    const a = join(t.work, "apps", "alpha"), b = join(t.work, "apps", "beta"), c = join(t.work, "apps", "gamma");
    mkdirSync(join(a, ".stitap"), { recursive: true }); writeFileSync(join(a, ".stitap", "swarm-done"), "x");
    mkdirSync(b, { recursive: true });
    mkdirSync(join(c, "design"), { recursive: true }); writeFileSync(join(c, "design", "g.md"), "# Gamma: test\n");
    writeFileSync(join(t.work, "apps", "STOP-ALL"), "");
    const lines = [];
    const r = await S.buildApps(t.rt, [a, b, c], { log: (l) => lines.push(l), videos: false });
    assert.deepEqual(r, []);
    assert.match(lines.join("\n"), /STOP-ALL: stopping before alpha/);
  } finally { await t.close(); }
});

test("swarm: the web UI serves /swarm and streams the board's timeline only with the token", async () => {
  const t = await setup(cfg);
  try {
    const { mkdirSync, writeFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const K = t.rt.kanban;
    story(K, { title: "Chart screen", cwd: t.work });
    mkdirSync(join(t.work, ".stitap"), { recursive: true });
    writeFileSync(join(t.work, ".stitap", "swarm.jsonl"), JSON.stringify({ at: new Date().toISOString(), type: "probe", agent: "ui1", healthy: true }) + "\n");
    const { startServer } = await import(dist("server/http.js"));
    const srv = await startServer(t.rt, { port: 0, host: "127.0.0.1" });
    const base = srv.url.replace(/\/$/, "");
    const page = await (await fetch(`${base}/swarm`)).text();
    assert.match(page, /stitaP Swarm Live/); const ev = page.match(/__SWARM_EVENTS="([^"]+)"/)[1];
    assert.equal((await fetch(`${base}/api/swarm/events`)).status, 401);
    const ac = new AbortController(); const r = await fetch(base + ev, { signal: ac.signal });
    const reader = r.body.getReader(); const { value } = await reader.read(); await reader.cancel().catch(() => {}); ac.abort();
    assert.match(new TextDecoder().decode(value), /"type":"probe"/);
    await Promise.race([srv.close(), new Promise((r) => setTimeout(r, 3000))]);
  } finally { await t.close(); }
});

test("swarm: results go to the wiki (run page, agent pages, records) and the Manager prefers the agent with the better record", async () => {
  const t = await setup(cfg.replace("swarm: { strengths: [backend, ml], max_parallel: 1 }", "swarm: { strengths: [backend, ml, ui], max_parallel: 2 }"));
  try {
    const { readFileSync, existsSync } = await import("node:fs");
    const { join } = await import("node:path");
    const S = await import(dist("kanban/swarm.js"));
    const K = t.rt.kanban;
    const agents = S.swarmAgents(t.rt);
    const mgr = new S.SwarmManager(t.rt, agents, t.work);
    // be1 has a strong ui record, ui1 a weak one: with equal room the ui card goes to be1
    mgr.records.be1 = { ui: { done: 8, failed: 0, minutes: [10] } };
    mgr.records.ui1 = { ui: { done: 1, failed: 6, minutes: [30] } };
    const c = story(K, { title: "Chart screen", cwd: t.work });
    mgr.assign();
    assert.equal(K.get(c.key).assignee, "be1");
    mgr.event("start", { card: c.key, agent: "be1", title: "Chart screen" });
    mgr.noteResult(K.get(c.key), true, false);
    assert.equal(mgr.records.be1.ui.done, 9);
    mgr.noteResult({ ...K.get(c.key), assignee: "ui1" }, false, true);   // a model outage does not count against skill
    assert.equal(mgr.records.ui1.ui.failed, 6);
    const pages = S.writeSwarmWiki(t.rt, t.work, mgr);
    const root = S.swarmWikiDir(t.rt);
    assert.ok(pages.includes("agents/records.json"));
    assert.match(readFileSync(join(root, "swarm", `${t.work.split("/").pop()}.md`), "utf8"), /be1.*US\d+/s);
    assert.match(readFileSync(join(root, "agents", "be1.md"), "utf8"), /\| ui \| 9 \| 0 \|/);
    assert.equal(S.loadRecords(t.rt).be1.ui.done, 9);
    assert.ok(existsSync(join(root, "agents", "ui1.md")));
  } finally { await t.close(); }
});

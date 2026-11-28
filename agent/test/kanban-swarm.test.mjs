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

test("swarm fix: finds failing tests, syntax errors, missing imports, broken pages, gap sections; cards never share a file", async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const F = await import(dist("kanban/fixer.js"));
  const d = mkdtempSync(join(tmpdir(), "fix-"));
  for (const x of ["js/lib", "tests", "css"]) mkdirSync(join(d, x), { recursive: true });
  writeFileSync(join(d, "js/lib/auth.js"), "export const login = () => 1;\n");
  writeFileSync(join(d, "js/lib/math.js"), "export const add = (a, b) => a - b;\n");
  writeFileSync(join(d, "js/lib/broken.js"), "export const x = ;\n");
  writeFileSync(join(d, "js/lib/uses.js"), "import { y } from './nowhere.js';\nexport const z = y;\n");
  writeFileSync(join(d, "tests/math.test.mjs"), "import test from 'node:test'; import assert from 'node:assert/strict'; import { add } from '../js/lib/math.js';\ntest('add', () => assert.equal(add(2, 2), 4));\n");
  writeFileSync(join(d, "index.html"), '<link rel="stylesheet" href="css/missing.css"><h1>Hi</h1>');
  writeFileSync(join(d, "fix-gaps.md"), "# Gaps\n## Overview\nx\n### 1. Auth\n**Files to modify:** `server/auth.js`\n### 2. Math rounding\n**Files:** `js/lib/math.js`\n");
  const ps = await F.findProblems(d);
  const kinds = (k) => ps.filter((p) => p.kind === k);
  assert.equal(kinds("test").length, 1); assert.deepEqual(kinds("test")[0].files, ["tests/math.test.mjs", "js/lib/math.js"]);
  assert.ok(kinds("syntax").some((p) => p.files[0] === "js/lib/broken.js"));
  assert.ok(kinds("import").some((p) => p.files[0] === "js/lib/uses.js" && /nowhere/.test(p.detail)));
  assert.ok(kinds("page").some((p) => /missing\.css/.test(p.detail)));
  assert.ok(kinds("page").some((p) => /No page loads the JavaScript/.test(p.title)));
  assert.ok(kinds("script").length === 1);
  const gaps = kinds("gap"); assert.deepEqual(gaps.map((g) => g.title), ["Auth", "Math rounding"]);
  assert.deepEqual(gaps[0].files, ["js/lib/auth.js"]);           // moved path matched by name
  // the failing math test and the "Math rounding" gap share js/lib/math.js: one card
  const groups = F.groupProblems(ps);
  const owners = new Map();
  for (const [i, g] of groups.entries()) for (const f of g.flatMap((p) => p.files)) { if (/test/.test(f)) continue; assert.ok(!owners.has(f) || owners.get(f) === i, `${f} in two cards`); owners.set(f, i); }
  assert.ok(groups.some((g) => g.some((p) => p.kind === "test") && g.some((p) => p.title === "Math rounding")));
});

test("swarm fix: the board gets one ready card per group, each writing its own test, pinned for this process only", async () => {
  const t = await setup(cfg);
  try {
    const F = await import(dist("kanban/fixer.js"));
    const K = t.rt.kanban;
    const activeBefore = K.boards.activeId();
    const ps = [{ kind: "gap", files: ["a.js"], title: "A", detail: "a" }, { kind: "gap", files: ["a.js", "b.js"], title: "B", detail: "b" }, { kind: "gap", files: ["c.js"], title: "C", detail: "c" }];
    const plan = F.planFixBoard(t.rt, t.work, ps);
    assert.equal(plan.cards.length, 2);
    const b = K.boards.get(plan.board);
    const cards = K.list(undefined, b.id).filter((c) => c.type !== "epic");
    assert.ok(cards.every((c) => c.status === "ready" && c.writes_tests && /tests\/fix-\d\d-/.test(c.test_cmd)));
    assert.equal(K.boards.activeId(), activeBefore);               // the profile's active board is untouched
    K.boards.pin(plan.board);
    assert.equal(K.boards.activeId(), b.id);                       // ...this process works the fix board
    assert.equal(K.ready().length, 2);
    K.boards.pin(null);
    assert.equal(K.boards.activeId(), activeBefore);
  } finally { await t.close(); }
});

test("swarm: the Manager spreads cards so no agent sits idle while another has a queue", async () => {
  const t = await setup(cfg.replace("swarm: { strengths: [ui, general], max_parallel: 2 }", "swarm: { strengths: [general], max_parallel: 2 }"));
  try {
    const S = await import(dist("kanban/swarm.js"));
    const K = t.rt.kanban;
    const mgr = new S.SwarmManager(t.rt, S.swarmAgents(t.rt), t.work);
    // five "general" cards: ui1 has the general strength, be1 does not; be1 must still get work (it has room for 1)
    for (let i = 0; i < 5; i++) story(K, { title: `Tidy names ${i}`, cwd: t.work });
    mgr.assign();
    const by = (a) => K.list("ready").filter((c) => c.assignee === a).length;
    assert.ok(by("be1") >= 1, "the agent without the strength still gets a card");
    assert.ok(by("ui1") >= 2);
    assert.equal(by("ui1") + by("be1"), 5);
  } finally { await t.close(); }
});

test("swarm: a waiting card moves from a busy agent to one that is clearly less loaded", async () => {
  const t = await setup(cfg.replace("swarm: { strengths: [ui, general], max_parallel: 2 }", "swarm: { strengths: [general], max_parallel: 3 }").replace("swarm: { strengths: [backend, ml], max_parallel: 1 }", "swarm: { strengths: [backend], max_parallel: 3 }"));
  try {
    const S = await import(dist("kanban/swarm.js"));
    const K = t.rt.kanban;
    const mgr = new S.SwarmManager(t.rt, S.swarmAgents(t.rt), t.work);
    const cs = []; for (let i = 0; i < 4; i++) cs.push(story(K, { title: `Tidy names ${i}`, cwd: t.work }));
    for (const c of cs) K.update(c.id, { assignee: "ui1" });     // all four waiting on ui1 (as after a restart)
    mgr.assign();
    const by = (a) => K.list("ready").filter((c) => c.assignee === a).length;
    assert.ok(by("be1") >= 1 && by("ui1") <= 3, `ui1 ${by("ui1")}, be1 ${by("be1")}`);
    assert.ok(Math.abs(by("ui1") - by("be1")) <= 2);
  } finally { await t.close(); }
});

test("swarm: stray work in the checkout is stashed at start, and untracked files in a merge's way are moved aside", async () => {
  const { mkdtempSync, writeFileSync, existsSync, readFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { execFileSync } = await import("node:child_process");
  const S = await import(dist("kanban/swarm.js"));
  const W = await import(dist("runtime/worktree.js"));
  const d = mkdtempSync(join(tmpdir(), "swarm-repo-"));
  const git = (...a) => execFileSync("git", a, { cwd: d, encoding: "utf8" }).trim();
  writeFileSync(join(d, "a.txt"), "1");
  S.ensureRepo(d, () => {});                                         // first commit
  assert.ok(git("log", "--oneline").length > 0);
  writeFileSync(join(d, "stray.js"), "left over");
  S.ensureRepo(d, () => {});                                         // stray work → stash
  assert.equal(git("status", "--porcelain"), "");
  assert.match(git("stash", "list"), /uncommitted change/);
  // a branch adds b.js; the checkout has an untracked b.js in the way
  git("checkout", "-q", "-b", "kanban/X"); writeFileSync(join(d, "b.js"), "branch"); git("add", "b.js"); git("-c", "user.name=t", "-c", "user.email=t@e", "commit", "-qm", "X");
  git("checkout", "-q", "main"); writeFileSync(join(d, "b.js"), "in the way");
  await W.mergeWorktree({ root: d, branch: "kanban/X" }, "merge X");
  assert.equal(readFileSync(join(d, "b.js"), "utf8"), "branch");
  assert.ok(existsSync(join(d, ".stitap", "merge-backup")));
});

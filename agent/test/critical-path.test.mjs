import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync as _rf } from "node:fs";
import { setup, dist, story } from "./helpers.mjs";

const cfg = (extra = "") => `kanban:
  enforce_commit_keys: false
  workers: 30
  swarm_critical_min: 3
  swarm_race_minutes: 20
${extra}agents:
  ui1:
    model: { name: mock }
    swarm: { strengths: [ui, general], max_parallel: 1 }
  be1:
    model: { name: mock }
    swarm: { strengths: [backend], max_parallel: 1 }
`;

const card = (id, status, deps = [], o = {}) => ({ id, key: id, status, depends_on: deps, ...o });

test("critical path: hubs are counted through other cards; done cards and epics do not count", async () => {
  const C = await import(dist("kanban/critical-path.js"));
  const cards = [
    card("H", "running"),
    card("A", "ready", ["H"]), card("B", "ready", ["A"]), card("C", "ready", ["B", "H"]),   // B and C wait on H through A
    card("D", "done", ["H"]),                                                                // done: not counted
    card("E", "ready", ["D"]),                                                               // waits on a done card only
    card("EP", "ready", ["H"], { type: "epic" }),
  ];
  const n = C.blockingCounts(cards);
  assert.equal(n.get("H"), 3);
  assert.equal(n.get("A"), 2);
  assert.equal(n.get("B"), 1);
  assert.equal(n.get("E"), 0);
  assert.equal(n.has("D"), false);
  // critical only while most free agents have nothing they may start
  assert.deepEqual(C.criticalCards(cards, { min: 3, freeAgents: 4, startable: [] }).map((x) => [x.card.id, x.blocks]), [["H", 3]]);
  assert.equal(C.criticalCards(cards, { min: 4, freeAgents: 4, startable: [] }).length, 0);
  assert.equal(C.criticalCards(cards, { min: 3, freeAgents: 4, startable: ["E", "X", "Y"] }).length, 0, "free agents have other work");
  assert.equal(C.criticalCards(cards, { min: 3, freeAgents: 0, startable: [] }).length, 0, "nobody free");
});

test("critical path: the fastest healthy agent wins; slow, cooling and recently throttled agents lose", async () => {
  const C = await import(dist("kanban/critical-path.js"));
  const now = 10_000_000;
  const ag = (name, o = {}) => ({ name, def: { model: { name } }, strengths: o.strengths ?? ["general"], max: 1, healthy: o.healthy ?? true, fails: o.fails ?? 0, ...o.x });
  const slow = ag("slow", { x: { probeMs: 90_000 } }), fast = ag("fast", { x: { probeMs: 3_000 } });
  const cool = ag("cool", { x: { probeMs: 1_000, coolUntil: now + 60_000 } });
  const wasCool = ag("wascool", { x: { probeMs: 2_000, coolUntil: now - 60_000 } });
  const benched = ag("benched", { healthy: false, x: { probeMs: 500 } });
  let r = C.fastestAgents([slow, fast, cool, benched], { now });
  assert.deepEqual(r.map((x) => x.agent.name), ["fast", "slow"]);
  r = C.fastestAgents([wasCool, fast], { now });
  assert.equal(r[0].agent.name, "fast", "throttled 1 min ago: counted twice as slow");
  // recent usage beats the probe: the probe said slow was quick, but its requests now come 2 minutes apart
  const usage = [0, 1, 2, 3].map((i) => ({ session_id: "s1", model: "slow", created_at: now - 600_000 + i * 120_000 }))
    .concat([0, 1, 2, 3].map((i) => ({ session_id: "s2", model: "fast", created_at: now - 100_000 + i * 20_000 })));
  r = C.fastestAgents([ag("slow", { x: { probeMs: 1_000 } }), ag("fast", { x: { probeMs: 5_000 } })], { now, usage });
  assert.deepEqual(r.map((x) => [x.agent.name, x.ms]), [["fast", 20_000], ["slow", 120_000]]);
  // strengths break an exact tie
  r = C.fastestAgents([ag("gen", { x: { probeMs: 4_000 } }), ag("uiA", { strengths: ["ui"], x: { probeMs: 4_000 } })], { now, kind: "ui" });
  assert.equal(r[0].agent.name, "uiA");
});

/** A git repo board with a hub card H (ui text) and three cards waiting on it. */
async function hubBoard(extra = "") {
  const t = await setup(cfg(extra));
  const { writeFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { execFileSync } = await import("node:child_process");
  const git = (cwd, ...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a], { cwd, encoding: "utf8" });
  writeFileSync(join(t.work, ".gitignore"), ".stitap/\n.stitap-worktrees/\n");
  writeFileSync(join(t.work, "README.md"), "app\n");
  git(t.work, "init", "-q", "-b", "main"); git(t.work, "add", "-A"); git(t.work, "commit", "-qm", "start");
  const K = t.rt.kanban;
  const H = story(K, { title: "Dashboard screen", cwd: t.work, test_cmd: "test -f done.txt" });
  for (let i = 0; i < 3; i++) story(K, { title: `Chart widget ${i}`, cwd: t.work, depends_on: [H.id] });
  const S = await import(dist("kanban/swarm.js"));
  const C = await import(dist("kanban/critical-path.js"));
  const agents = S.swarmAgents(t.rt);
  agents.find((a) => a.name === "ui1").probeMs = 90_000;   // overloaded
  agents.find((a) => a.name === "be1").probeMs = 2_000;
  const mgr = new S.SwarmManager(t.rt, agents, t.work);
  return { t, K, H, S, C, mgr, agents, git };
}

test("critical path: a hub card goes to the fastest agent, not the one whose strengths match", async () => {
  const { t, K, H, C, mgr } = await hubBoard();
  try {
    mgr.assign();
    assert.equal(K.get(H.key).assignee, "ui1", "without the critical path: strengths decide");
    K.update(H.id, { assignee: undefined });
    mgr.critical = new C.CriticalPath(t.rt, mgr);
    mgr.assign();
    assert.equal(K.get(H.key).assignee, "be1", "critical: the fastest agent");
    const ev = _rf(mgr.log, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.ok(ev.some((e) => e.type === "critical" && e.card === H.key && e.blocks === 3 && e.agent === "be1"));
  } finally { await t.close(); }
});

/** H running on the slow agent in its own worktree since now. */
async function runningHub(b) {
  const W = await import(dist("runtime/worktree.js"));
  const w = await W.createWorktree(b.t.work, b.H.key, "kanban/");
  b.K.update(b.H.id, { status: "running", assignee: "ui1", session_id: "s-orig", worktree: { path: w.path, branch: w.branch, root: w.root, base: w.base, cwd: w.cwd } });
  return w;
}

test("critical path: a stuck hub is raced after N minutes without progress; the first copy to pass wins and is merged, the loser's worktree and branch are removed", async () => {
  const b = await hubBoard("  worktrees: true\n");
  const { existsSync } = await import("node:fs");
  const { join } = await import("node:path");
  try {
    const orig = await runningHub(b);
    let clock = Date.now();
    const calls = { stop: 0, run: [] };
    const crit = new b.C.CriticalPath(b.t.rt, b.mgr, () => {}, {
      now: () => clock,
      stopAttempt: async () => { calls.stop++; return true; },
      interrupt: () => {},
      runAttempt: async (c, agent, cwd, onSession) => {
        onSession("s-race"); calls.run.push({ agent, cwd });
        const { writeFileSync } = await import("node:fs");
        writeFileSync(join(cwd, "done.txt"), "ok\n");
        b.git(cwd, "add", "-A"); b.git(cwd, "commit", "-qm", `${c.key}: done by the race copy`);
        return { sessionId: "s-race", final: "done" };
      },
    });
    b.mgr.critical = crit;
    clock = Date.now() + 10 * 60_000; await crit.tick();
    assert.equal(crit.races.size, 0, "10 min: too early");
    clock = Date.now() + 15 * 60_000; crit.noteEvent({ type: "tool_start", sessionId: "s-orig", name: "read_file" });
    clock = Date.now() + 21 * 60_000; await crit.tick();
    assert.equal(crit.races.size, 0, "a tool call 6 min ago is progress");
    clock = Date.now() + 36 * 60_000; await crit.tick();
    assert.equal(crit.races.size, 1, "21 min without progress: raced");
    const race = crit.races.get(b.H.id);
    assert.equal(race.agent, "be1");
    assert.equal(b.mgr.racing.get("be1"), b.H.key);
    await race.done;
    const c = b.K.get(b.H.key);
    assert.equal(c.status, "done");
    assert.equal(c.assignee, "be1");
    assert.equal(calls.stop, 1, "the slow attempt was stopped");
    assert.ok(existsSync(join(b.t.work, "done.txt")), "the race copy's work is merged into main");
    assert.equal(existsSync(race.wt.path), false, "race worktree removed after the merge");
    assert.equal(existsSync(orig.path), false, "the slow attempt's worktree removed");
    const branches = b.git(b.t.work, "branch", "--list");
    assert.doesNotMatch(branches, /kanban\/|kanban-race\//, "both branches deleted");
    assert.equal(crit.races.size, 0); assert.equal(b.mgr.racing.size, 0);
    assert.equal(crit.consume(b.H.id), true, "the run loop does not count the finish again");
    const ev = _rf(b.mgr.log, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.ok(ev.some((e) => e.type === "race" && e.card === b.H.key && e.agent === "be1" && e.from === "ui1"));
    assert.ok(ev.some((e) => e.type === "race-won" && e.card === b.H.key && e.agent === "be1" && e.loser === "ui1"));
    assert.ok(ev.some((e) => e.type === "done" && e.card === b.H.key && e.agent === "be1"));
  } finally { await b.t.close(); }
});

test("critical path: when the first attempt finishes first, the race copy is stopped and its worktree and branch removed", async () => {
  const b = await hubBoard("  worktrees: true\n");
  const { existsSync } = await import("node:fs");
  try {
    await runningHub(b);
    let clock = Date.now() + 25 * 60_000, release;
    const interrupted = [];
    const crit = new b.C.CriticalPath(b.t.rt, b.mgr, () => {}, {
      now: () => clock,
      stopAttempt: async () => { throw new Error("the winner must not be stopped"); },
      interrupt: (sid) => { interrupted.push(sid); release?.(); },
      runAttempt: (c, agent, cwd, onSession) => { onSession("s-race"); return new Promise((r) => { release = () => r({ sessionId: "s-race", final: "(cancelled)" }); }); },
    });
    await crit.tick();
    const race = crit.races.get(b.H.id);
    assert.ok(race && existsSync(race.wt.path));
    b.K.update(b.H.id, { status: "done" });            // the original passed its check
    await crit.tick();
    await race.done;
    assert.deepEqual(interrupted, ["s-race"]);
    assert.equal(existsSync(race.wt.path), false);
    assert.doesNotMatch(b.git(b.t.work, "branch", "--list"), /kanban-race\//);
    assert.equal(b.K.get(b.H.key).assignee, "ui1");
    const ev = _rf(b.mgr.log, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.ok(ev.some((e) => e.type === "race-lost" && e.agent === "be1"));
  } finally { await b.t.close(); }
});

test("critical path: without worktrees the stuck hub is reassigned to the fastest free agent, with a comment, and the stop is not counted", async () => {
  const b = await hubBoard();
  try {
    b.K.update(b.H.id, { status: "running", assignee: "ui1", session_id: "s-orig" });
    let clock = Date.now() + 19 * 60_000, stops = 0;
    const crit = new b.C.CriticalPath(b.t.rt, b.mgr, () => {}, {
      now: () => clock,
      // what the board does when a stopped worker lets go: the card goes back to ready
      stopAttempt: async (c) => { stops++; b.K.update(c.id, { status: "ready" }); return true; },
      runAttempt: async () => { throw new Error("no race without worktrees"); },
    });
    await crit.tick();
    assert.equal(stops, 0, "19 min: too early");
    clock = Date.now() + 21 * 60_000; await crit.tick();
    assert.equal(stops, 1);
    const c = b.K.get(b.H.key);
    assert.equal(c.assignee, "be1");
    assert.equal(c.status, "ready");
    assert.ok(!(c.retry_after > Date.now()), "startable at once");
    assert.ok(c.comments.some((k) => /^Swarm critical path:.*gave the card to be1/.test(k.text)));
    assert.equal(crit.consume(b.H.id), true, "ui1's stopped attempt is not counted as a failure");
    assert.equal(crit.consume(b.H.id), false, "only once");
    await crit.tick();
    assert.equal(stops, 1, "once per card");
    const ev = _rf(b.mgr.log, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.ok(ev.some((e) => e.type === "reassign" && e.card === b.H.key && e.agent === "be1" && e.from === "ui1"));
  } finally { await b.t.close(); }
});

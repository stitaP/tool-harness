// Idle agents start the next app (parallel-apps.ts): PortalForge, 2026-12-08, five agents idle for ~5 h behind US0258.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup, dist, story } from "./helpers.mjs";

const cfg = `kanban:
  enforce_commit_keys: false
  workers: 30
agents:
  a1:
    model: { name: mock }
    swarm: { strengths: [general], max_parallel: 1 }
  a2:
    model: { name: mock }
    swarm: { strengths: [general], max_parallel: 1 }
  a3:
    model: { name: mock }
    swarm: { strengths: [general], max_parallel: 1 }
`;

/** Two apps' boards, each worked through its own KanbanBoard (as buildApps does for an app opened next to another). */
async function twoApps(t, o = {}) {
  const P = await import(dist("kanban/parallel-apps.js"));
  const S = await import(dist("kanban/swarm.js"));
  const { mkdirSync } = await import("node:fs");
  const { join } = await import("node:path");
  let clock = 0;
  const fleet = new P.AppFleet({ idleMinutes: 10, parallelApps: 2, now: () => clock, maxOf: P.configMax(t.rt), ...o });
  const app = (name, rank) => {
    const dir = join(t.work, name); mkdirSync(dir, { recursive: true });
    const view = P.kanbanView(t.rt);
    const b = view.kanban.boards.create(name, "", dir);
    view.kanban.boards.pin(b.id);
    const K = view.kanban;
    const loop = fleet.join(name, b.id, rank, K);
    const mgr = new S.SwarmManager(view, S.swarmAgents(t.rt), dir);
    return { name, dir, view, K, board: b.id, loop, mgr, attach: () => fleet.attach(loop, mgr) };
  };
  return { P, S, fleet, app, setClock: (m) => { clock = m * 60_000; } };
}

const reset = (t) => { for (const c of t.rt.kanban.listAll("running")) t.rt.db.putRecord("kanban", c.id, { ...c, status: "ready" }); };

test("parallel apps: each app gets its own board instance; pins and events stay separate", async () => {
  const t = await setup(cfg);
  try {
    const P = await import(dist("kanban/parallel-apps.js"));
    const v1 = P.kanbanView(t.rt), v2 = P.kanbanView(t.rt);
    assert.notEqual(v1.kanban, t.rt.kanban); assert.notEqual(v1.kanban, v2.kanban);
    const b1 = v1.kanban.boards.create("one"), b2 = v2.kanban.boards.create("two");
    v1.kanban.boards.pin(b1.id); v2.kanban.boards.pin(b2.id);
    const c = story(v2.kanban, { title: "Card on two", cwd: t.work });
    assert.equal(c.board, b2.id);
    assert.equal(v1.kanban.boards.activeId(), b1.id);
    assert.equal(t.rt.kanban.boards.pinnedId(), undefined);       // the profile's own board is untouched
    assert.equal(v2.kanban.list().length, 2); assert.equal(v1.kanban.list().length, 0);
    const seen = []; const f = (e) => seen.push(e); v1.on("event", f); t.rt.emit("event", { type: "x" }); v1.off("event", f); t.rt.emit("event", { type: "y" });
    assert.deepEqual(seen.map((e) => e.type), ["x"]);
    assert.equal(v1.home, t.rt.home);
  } finally { await t.close(); }
});

test("parallel apps: the build is idle only after kanban.swarm_idle_minutes of free agents with nothing to start", async () => {
  const t = await setup(cfg);
  try {
    const { fleet, app, setClock } = await twoApps(t);
    const A = app("alpha", 0);
    const hub = story(A.K, { title: "Hub screen", cwd: A.dir });
    const wait = story(A.K, { title: "Waits on the hub", cwd: A.dir, depends_on: [hub.id] });
    A.K.update(hub.id, { status: "running", assignee: "a1" });
    assert.equal(fleet.shouldOpen(), null, "no Manager yet: the app is still starting");
    A.attach();
    setClock(0); assert.equal(fleet.shouldOpen(), null);
    setClock(9); assert.equal(fleet.shouldOpen(), null);
    setClock(10); const why = fleet.shouldOpen();
    assert.match(why, /2 free agent\(s\) \(a2, a3\)/); assert.match(why, new RegExp(`${hub.key} running`)); assert.match(why, /for 10 min/);
    // a startable card ends the stall and the count starts again
    const free = story(A.K, { title: "Standalone page", cwd: A.dir });
    setClock(11); assert.equal(fleet.shouldOpen(), null);
    A.K.update(free.id, { status: "blocked" });
    setClock(12); assert.equal(fleet.shouldOpen(), null);
    setClock(21); assert.equal(fleet.shouldOpen(), null);
    setClock(22); assert.ok(fleet.shouldOpen());
    // no idle time counts while another app is opening (design, approval, probe)
    fleet.started("beta"); setClock(40); assert.equal(fleet.shouldOpen(), null);
    fleet.ended("beta"); setClock(41); assert.equal(fleet.shouldOpen(), null);
    // every agent busy: nothing to gain from another app
    A.K.update(wait.id, { status: "blocked" });
    const b = story(A.K, { title: "Other", cwd: A.dir }), c = story(A.K, { title: "Third", cwd: A.dir });
    A.K.update(b.id, { status: "running", assignee: "a2" }); A.K.update(c.id, { status: "running", assignee: "a3" });
    setClock(60); assert.equal(fleet.shouldOpen(), null); setClock(80); assert.equal(fleet.shouldOpen(), null);
  } finally { reset(t); await t.close(); }
});

test("parallel apps: one agent, one card across boards; a card on a busy agent moves to a free one", async () => {
  const t = await setup(cfg);
  try {
    const { fleet, app } = await twoApps(t);
    const A = app("alpha", 0), B = app("beta", 1);
    A.attach(); B.attach();
    const x = story(A.K, { title: "Hub screen", cwd: A.dir });
    A.K.update(x.id, { status: "running", assignee: "a1" });
    const y = story(B.K, { title: "Login page", cwd: B.dir });
    B.K.update(y.id, { assignee: "a1" });
    assert.ok(B.K.ready().some((c) => c.id === y.id), "outside tick() the card still counts as startable");
    assert.deepEqual(fleet.gate(B.loop, B.K.ready()).map((c) => c.key), []);
    assert.equal(await B.K.tick(), 0, "a1 runs a card on alpha: beta's tick does not start a second one");
    assert.equal(B.K.get(y.id).status, "ready");
    B.mgr.assign();
    const to = B.K.get(y.id).assignee;
    assert.ok(to === "a2" || to === "a3", `moved to a free agent, got ${to}`);
    assert.equal(await B.K.tick(), 1);
    const running = t.rt.kanban.listAll("running");
    for (const n of ["a1", "a2", "a3"]) assert.ok(running.filter((c) => c.assignee === n).length <= 1, `${n} holds at most one card`);
    assert.equal(fleet.busy("a1"), 1); assert.equal(fleet.busy(to), 1);
    fleet.leave(B.loop);
    assert.equal(Object.prototype.hasOwnProperty.call(B.K, "tick"), false, "leave() restores the board's own tick()");
  } finally { reset(t); await t.close(); }
});

test("parallel apps: the earlier app's startable cards come first", async () => {
  const t = await setup(cfg);
  try {
    const { fleet, app } = await twoApps(t);
    const A = app("alpha", 0), B = app("beta", 1);
    A.attach(); B.attach();
    const hub = story(A.K, { title: "Hub", cwd: A.dir });
    A.K.update(hub.id, { status: "running", assignee: "a1" });
    const q = story(B.K, { title: "Beta one", cwd: B.dir }), r = story(B.K, { title: "Beta two", cwd: B.dir });
    B.K.update(q.id, { assignee: "a2" }); B.K.update(r.id, { assignee: "a3" });
    assert.deepEqual(fleet.gate(B.loop, B.K.ready()).map((c) => c.key).sort(), [q.key, r.key].sort());
    // a card on alpha becomes startable: its agent is kept for it, beta does not start a card on that agent
    const p = story(A.K, { title: "Alpha next", cwd: A.dir });
    A.K.update(p.id, { assignee: "a2" });
    assert.deepEqual([...fleet.reserved(B.loop)], ["a2"]);
    assert.deepEqual(fleet.gate(B.loop, B.K.ready()).map((c) => c.key), [r.key]);
    assert.deepEqual(fleet.gate(A.loop, A.K.ready()).map((c) => c.key), [p.key], "the earliest app is never held back");
    // alpha's card on a busy agent: another free agent is kept for it instead
    A.K.update(p.id, { assignee: "a1" });
    const kept = [...fleet.reserved(B.loop)];
    assert.equal(kept.length, 1); assert.notEqual(kept[0], "a1");
    A.mgr.assign();   // alpha's Manager (with the fleet's step) moves its card off the busy agent
    assert.equal(A.K.get(p.id).assignee, kept[0]);
    // once alpha's card runs, beta may use the remaining free agent again
    A.K.update(p.id, { status: "running" });
    assert.equal(fleet.reserved(B.loop).size, 0);
    assert.equal(fleet.gate(B.loop, B.K.ready()).length, 1);
  } finally { reset(t); await t.close(); }
});

/** A fake app for the scheduler: runs until released or aborted. */
function fakeJob(slug, state, signal) {
  let release; const done = new Promise((r) => { release = r; });
  const job = {
    slug, ran: false, parallel: undefined,
    stopRequested: () => !!state.stop?.includes(slug),
    run: async (how) => {
      job.ran = true; job.parallel = how.parallel;
      state.now++; state.max = Math.max(state.max, state.now);
      await Promise.race([done, new Promise((r) => signal?.addEventListener("abort", r, { once: true }))]);
      state.now--;
      return { app: slug, done: 1, open: 0, reason: signal?.aborted ? "stop requested" : "board finished" };
    },
    release: () => release(),
  };
  return job;
}
const tickMs = (ms) => new Promise((r) => setTimeout(r, ms));

test("parallel apps: a stalled build opens the next app, logs why, and returns results in the apps' order", async () => {
  const P = await import(dist("kanban/parallel-apps.js"));
  const fleet = new P.AppFleet({ parallelApps: 2 });
  let stalled = false; fleet.shouldOpen = () => (stalled ? "2 free agent(s) (a2, a3) and nothing they may start" : null);
  const state = { now: 0, max: 0 }, lines = [];
  const [a, b] = [fakeJob("alpha", state), fakeJob("beta", state)];
  const run = P.runAppQueue([a, b], fleet, { pollMs: 5, log: (l) => lines.push(l) });
  await tickMs(30);
  assert.equal(b.ran, false, "beta waits while alpha has work");
  stalled = true; await tickMs(30);
  assert.equal(b.ran, true); assert.equal(b.parallel, true);
  assert.match(lines.join("\n"), /parallel: starting beta next to alpha \(2 of at most 2 apps at once\): 2 free agent/);
  b.release(); await tickMs(20); a.release();
  const r = await run;
  assert.deepEqual(r.map((x) => x.app), ["alpha", "beta"]);
});

test("parallel apps: at most kanban.swarm_parallel_apps apps at once (1 = one after another)", async () => {
  const P = await import(dist("kanban/parallel-apps.js"));
  for (const limit of [1, 2, 3]) {
    const fleet = new P.AppFleet({ parallelApps: limit }); fleet.shouldOpen = () => "stalled";
    const state = { now: 0, max: 0 };
    const jobs = ["a", "b", "c", "d"].map((s) => fakeJob(s, state));
    const run = P.runAppQueue(jobs, fleet, { pollMs: 3, log: () => {} });
    await tickMs(60);
    assert.equal(state.now, limit, `limit ${limit}`);
    assert.equal(jobs.filter((j) => j.ran).length, limit);
    jobs[0].release(); await tickMs(40);
    assert.equal(jobs.filter((j) => j.ran).length, Math.min(4, limit + 1), "a finished app frees its place");
    for (const j of jobs) j.release();
    for (let i = 0; i < 20 && jobs.some((j) => !j.ran); i++) { await tickMs(20); for (const j of jobs) j.release(); }
    const r = await run;
    assert.equal(r.length, 4); assert.ok(state.max <= limit);
    assert.equal(jobs.some((j) => j.parallel), limit > 1);
  }
});

test("parallel apps: config keys kanban.swarm_idle_minutes and kanban.swarm_parallel_apps", async () => {
  const t = await setup(cfg.replace("  workers: 30\n", "  workers: 30\n  swarm_idle_minutes: 3\n  swarm_parallel_apps: 4\n"));
  try {
    const { AppFleet } = await import(dist("kanban/parallel-apps.js"));
    const f = AppFleet.fromConfig(t.rt);
    assert.equal(f.limit, 4); assert.equal(f.idleMs, 3 * 60_000);
  } finally { await t.close(); }
});

test("parallel apps: an abort ends every app loop and opens no new app; STOP-ALL opens no new app", async () => {
  const P = await import(dist("kanban/parallel-apps.js"));
  const ac = new AbortController();
  const fleet = new P.AppFleet({ parallelApps: 3 }); fleet.shouldOpen = () => "stalled";
  const state = { now: 0, max: 0 };
  const jobs = ["a", "b", "c", "d"].map((s) => fakeJob(s, state, ac.signal));
  const run = P.runAppQueue(jobs, fleet, { pollMs: 3, signal: ac.signal, log: () => {} });
  await tickMs(50);
  assert.equal(state.now, 3);
  ac.abort();
  const r = await run;
  assert.equal(state.now, 0, "every loop ended");
  assert.equal(jobs[3].ran, false, "no app opened after the abort");
  assert.deepEqual(r.map((x) => x?.reason ?? null), ["stop requested", "stop requested", "stop requested", null]);

  const st = { now: 0, max: 0, stop: [] }, lines = [];
  const f2 = new P.AppFleet({ parallelApps: 2 }); f2.shouldOpen = () => "stalled";
  const j2 = ["a", "b"].map((s) => fakeJob(s, st));
  st.stop.push("b");
  const run2 = P.runAppQueue(j2, f2, { pollMs: 3, log: (l) => lines.push(l) });
  await tickMs(30);
  assert.equal(j2[1].ran, false); assert.match(lines.join("\n"), /STOP-ALL: stopping before b/);
  j2[0].release();
  assert.deepEqual((await run2).map((x) => x?.app ?? null), ["a", null]);
});

test("parallel apps: buildApps still skips built and doc-less folders and keeps rt.kanban.swarmManaged as it was", async () => {
  const t = await setup(cfg);
  try {
    const { mkdirSync, writeFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const S = await import(dist("kanban/swarm.js"));
    const a = join(t.work, "apps", "alpha"), b = join(t.work, "apps", "beta");
    mkdirSync(join(a, ".stitap"), { recursive: true }); writeFileSync(join(a, ".stitap", "swarm-done"), "x");
    mkdirSync(b, { recursive: true });
    const lines = [];
    assert.deepEqual(await S.buildApps(t.rt, [a, b], { log: (l) => lines.push(l), videos: false }), []);
    assert.match(lines.join("\n"), /alpha: already built, skipped[\s\S]*beta: no design\/\*\.md, skipped/);
    assert.equal(t.rt.kanban.swarmManaged, false);
  } finally { await t.close(); }
});

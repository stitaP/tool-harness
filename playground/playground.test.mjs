import { test } from "node:test"; import assert from "node:assert/strict"; import { execFileSync } from "node:child_process"; import { existsSync, readFileSync } from "node:fs"; import { request } from "node:http";
import { JOBS, serve } from "./server.mjs"; import { nextStep } from "./practice.mjs";
const HERE = new URL(".", import.meta.url), UI = new URL("../agent/ui/", import.meta.url);
test("a practice agent runs the test before it says it is finished", () => {
  const card = { id: "x", title: "X", file: "x.mjs", answer: "good", stumble: "wrong" }, m = [{ role: "user", content: "card" }];
  const add = (s, result) => m.push({ role: "assistant", tool_calls: [{ function: { name: s.calls[0][0] } }] }, { role: "tool", content: result });
  let s = nextStep(card, m); assert.equal(s.calls[0][1].content, "wrong"); add(s, "ok"); s = nextStep(card, m); assert.equal(s.calls[0][0], "terminal"); add(s, "ℹ fail 1");
  s = nextStep(card, m); assert.equal(s.calls[0][1].content, "good"); add(s, "ok"); s = nextStep(card, m); add(s, "ℹ fail 0"); assert.equal(nextStep(card, m).calls, undefined);
});
test("it is the real app: the same screens, and its own Start Swarm finishes both sample boards", { timeout: 110_000 }, async () => {
  delete process.env.NODE_TEST_CONTEXT;   // with it, a card's own `node --test` run is skipped and counts as passed
  const s = await serve({ port: 0, pace: 0.1 }), api = (p, b) => fetch(s.url + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "x-stitap-token": s.token }, ...(b ? { body: JSON.stringify(b) } : {}) });
  try {
    for (const [path, file] of [["/", "index.html"], ["/boards", "boards.html"], ["/swarm", "swarm.html"]]) { const r = await fetch(s.url + path), own = readFileSync(new URL(file, UI), "utf8"), got = await r.text(); assert.ok(got.includes(own.slice(own.indexOf("<body"), own.indexOf("<script", own.indexOf("<body"))).slice(0, 3000)), path); assert.equal(r.headers.get("x-frame-options"), "DENY"); }
    const bad = await new Promise((ok) => request({ port: new URL(s.url).port, host: "127.0.0.1", headers: { host: "evil.example" } }, (r) => ok(r.statusCode)).end()); assert.equal(bad, 403);
    assert.equal((await fetch(s.url + "/api/swarm/mode", { method: "POST", body: "{}" })).status, 401);
    for (const job of JOBS) {
      assert.equal((await api("/api/swarm/mode", { mode: "swarm", board: job.name })).status, 200);
      const id = s.rt.kanban.boards.list().find((b) => b.name === job.name).id, cards = () => s.rt.kanban.list(undefined, id).filter((c) => c.type !== "epic");
      for (let i = 0; i < 90 && !cards().every((c) => c.status === "done" && !c.worktree); i++) await new Promise((r) => setTimeout(r, 500));
      assert.deepEqual(cards().map((c) => c.status), Array(6).fill("done"), JSON.stringify(cards().map((c) => [c.title, c.status, c.comments?.at(-1)?.text]))); assert.ok(cards().every((c) => /^practice-/.test(c.assignee)));
      const dir = new URL(`my-project/${job.id}/`, HERE), wrong = job.cards.find((c) => c.stumble); assert.ok(existsSync(new URL("index.html", dir))); assert.equal(readFileSync(new URL(wrong.file, dir), "utf8"), wrong.answer, "the wrong first try was caught and fixed");
      execFileSync(process.execPath, ["--test"], { cwd: dir }); await api("/api/swarm/stop", {});
    }
  } finally { await s.close(); }
});

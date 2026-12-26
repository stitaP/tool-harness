import { test } from "node:test"; import assert from "node:assert/strict"; import { readdirSync, readFileSync } from "node:fs";
import { readTeam, serve } from "./server.mjs"; import { nextStep } from "./practice.mjs";
const team = [{ name: "Ava", strengths: ["ui"], max: 1 }, { name: "ben", strengths: ["backend", "general", "docs"], max: 3 }];
const post = (s, p, b, type = "application/json") => fetch(s.url + p, { method: "POST", headers: { "content-type": type }, body: JSON.stringify(b) });
test("a team is checked before it runs", () => {
  assert.deepEqual(readTeam([{ name: " Ava 1 ", strengths: ["ui", "nope"], max: 99 }]), { "ava-1": { model: "", strengths: ["ui"], max: 3 } });
  for (const bad of [[], [{ name: "" , strengths: ["ui"] }], [{ name: "a", strengths: [] }], [team[0], team[0]], Array(7).fill(team[0])]) assert.throws(() => readTeam(bad));
  assert.throws(() => readTeam(team, true), /model/);
});
test("a practice agent runs the test before it says it is finished", () => {
  const card = { id: "x", title: "X", file: "x.mjs", answer: "good", stumble: "wrong" }, m = [{ role: "user", content: "card" }];
  const add = (s, result) => m.push({ role: "assistant", tool_calls: [{ function: { name: s.calls[0][0] } }] }, { role: "tool", content: result });
  let s = nextStep(card, m); assert.equal(s.calls[0][1].content, "wrong"); add(s, "ok"); s = nextStep(card, m); assert.equal(s.calls[0][0], "terminal"); add(s, "ℹ fail 1");
  s = nextStep(card, m); assert.equal(s.calls[0][1].content, "good"); add(s, "ok"); s = nextStep(card, m); add(s, "ℹ fail 0"); assert.equal(nextStep(card, m).calls, undefined);
});
for (const job of ["tip", "habits"]) test(`the real swarm finishes "${job}"`, { timeout: 90_000 }, async () => {
  delete process.env.NODE_TEST_CONTEXT;   // with it, a card's own `node --test` run is skipped and counts as passed
  const s = await serve({ port: 0, pace: 0.1 });
  try {
    assert.equal((await post(s, "api/run", { job, agents: team }, "text/plain")).status, 415);
    assert.equal((await post(s, "api/run", { job, agents: team, provider: "openrouter" })).status, 400);
    assert.equal((await post(s, "api/run", { job, agents: team })).status, 200); assert.equal((await post(s, "api/run", { job, agents: team })).status, 400);
    await s.wait(); const { run } = await (await fetch(s.url + "api/state")).json();
    assert.equal(run.phase, "done", JSON.stringify(run, null, 1)); assert.equal(run.cards.length, 6); assert.ok(run.cards.every((c) => ["ava", "ben"].includes(c.agent)));
    assert.ok(run.log.some((l) => /found a mistake/.test(l.text)), "the wrong first try was caught: " + JSON.stringify(run.log.map((l) => l.text))); const page = await fetch(s.url + "my-project/index.html"); assert.equal(page.status, 200); assert.match(page.headers.get("content-security-policy"), /sandbox/); const html = await page.text(); assert.match(html, /type="importmap"/); assert.match(html, /max-width/); assert.doesNotMatch(html, /src="src\/app|href="style/);
    for (const p of ["my-project/..%2fserver.mjs", "my-project/.stitap-protected", "my-project/%2e%2e/%2e%2e/package.json"]) assert.equal((await fetch(s.url + p)).status, 404, p);
  } finally { await s.close(); }
});
test("a key never reaches a file or the agents' commands", { timeout: 60_000 }, async () => {
  const s = await serve({ port: 0 }), key = "sk-playground-secret-123", real = globalThis.fetch; let sent = "";
  globalThis.fetch = async (u, o) => { if (String(u).startsWith(s.url)) return real(u, o); sent += new Headers(o?.headers).get("authorization") ?? ""; return new Response('{"error":{"message":"bad key"}}', { status: 401 }); };
  try {
    assert.equal((await post(s, "api/run", { job: "tip", provider: "groq", key, agents: [{ ...team[1], model: "m" }] })).status, 200);
    const { tmpdir } = await import("node:os"), look = () => readdirSync(tmpdir()).filter((d) => d.startsWith("buildbanyan-")).map((d) => { try { return readFileSync(`${tmpdir()}/${d}/config.yaml`, "utf8"); } catch { return ""; } }).join(""); assert.ok(!look().includes(key)); assert.ok(!Object.values(process.env).includes(key));
    const late = setTimeout(() => post(s, "api/stop", {}), 8000); await s.wait(); clearTimeout(late); const text = await (await fetch(s.url + "api/state")).text(); assert.ok(sent.includes(key)); assert.ok(!text.includes(key)); assert.notEqual(JSON.parse(text).run.phase, "running");
  } finally { globalThis.fetch = real; await s.close(); }
});

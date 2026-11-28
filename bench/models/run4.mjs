#!/usr/bin/env node
// Four-task model bench for the Tool Harness (2026-11-26). Each task runs one harness agent session on PROFILE (a local model
// server) in a fresh folder, then a hidden test the model never saw scores it.
//   T1 US0403  complex integration (SSE live updates) — the card Flint failed most (7 tries); from the commit before it
//   T2 US0402  moderate (installable app shell server) — Flint finished it in one try; from the commit before it
//   R1 US0417  research + code sample: UPI payment deep link (upi://pay)
//   R2 US0447  research + code sample: rider GPS from Traccar's REST API
// usage: node run4.mjs PROFILE NAME [--only T1,R1] [--minutes 45]
// Results: ~/Documents/AgenticAI/model-bench/NAME/<task>/ (work folders) and bench/models/results.jsonl (one row per task).
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, appendFileSync, copyFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const H = dirname(fileURLToPath(import.meta.url));
const HOME = process.env.HOME;
const HARNESS = join(H, "..", "..", "agent", "bin", "harness.mjs");
const DINE = join(HOME, "Documents/AgenticAI/dineflow");
const [profile, name] = process.argv.slice(2);
const opt = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const only = opt("--only", "") ? new Set(opt("--only").split(",")) : null;
const MINUTES = Number(opt("--minutes", 45));
// --reuse ready|wiki: give each task the ready tools the harness matches (as a card gets them); wiki adds the capability
// wiki pages. DineFlow's own modules are left out: T1/T2 replay DineFlow cards, and its later code would be the answer.
const REUSE = opt("--reuse", "");
async function reuseBlock(text, title) {
  if (!REUSE) return "";
  const AG = join(H, "..", "..", "agent", "dist");
  const { Runtime } = await import(join(AG, "runtime/runtime.js"));
  const { matchCapabilities, readyToolsBlock } = await import(join(AG, "kanban/capabilities.js"));
  const { wikiBlock } = await import(join(AG, "kanban/wiki.js"));
  const rt = await Runtime.create({ profile: "flint", cwd: ROOT, mcp: false });
  try {
    const caps = (await rt.kanban.capabilitiesAt(ROOT)).filter((c) => !/dineflow/i.test(c.project ?? "") && !/dineflow/i.test(c.id) && c.kind !== "store");
    const m = matchCapabilities(text, caps, { title, max: 6 });
    const ready = readyToolsBlock(m.map(({ cap, hits }) => ({ cap, hits })));
    const wiki = REUSE === "wiki" ? wikiBlock(rt.kanban.globalIndex(), m.map((x) => x.cap), { max: 3, budget: 6000 }) : "";
    return `\n\n${ready}${wiki ? `\n\n${wiki}` : ""}`;
  } finally { await rt.shutdown(); }
}
const ROOT = join(HOME, "Documents/AgenticAI/model-bench", name);
const C = join(H, "checks");
const card = (k) => readFileSync(join(C, `${k}.card.txt`), "utf8");
const RULES = "\n\nWORK RULES FOR THIS RUN: work only in the current folder. Plain Node.js ES modules, no npm packages, no npx. Run your check command until it passes, then stop with a two-line report. Do not commit.";

const TASKS = [
  { id: "T1", kind: "complex integration (failed most by Flint)", commit: "3ae539c", hidden: "hidden-US0403.test.mjs",
    prompt: () => card("US0403") + `\n\nINTERFACE (other code depends on these exact names):
- apps/console/server.mjs exports createServer({ publicDir, sseManager }) returning a node:http Server (keep the existing routes working).
- GET /events: Server-Sent Events, status 200, Content-Type text/event-stream, Cache-Control no-cache, Connection keep-alive.
- POST /events/publish with JSON {event, data}: 200 with {"status":"ok"}, and the event goes to every subscriber.
- src/modules/events.ts exports createSSEManager() with publish({event, data}) (data already a string), publishJson(event, object) and clientCount().
- Each event is written as "event: <name>\\ndata: <data>\\n\\n"; a client that disconnects is removed and later publishes still work.
- Your own test: tests/E1-S3-events.test.mjs, run with node --test tests/E1-S3-events.test.mjs (give each test a { timeout: 5000 }).` + RULES },
  { id: "T2", kind: "moderate (completed by Flint)", commit: "6481dc7", hidden: "hidden-US0402.test.mjs",
    prompt: () => card("US0402") + `\n\nINTERFACE (other code depends on these exact names):
- apps/console/server.mjs exports createServer({ publicDir }) returning a node:http Server (no framework).
- GET /sw.js: 200, JavaScript content type, a service worker that calls self.addEventListener.
- GET /manifest.webmanifest: 200, application/manifest+json, JSON with a non-empty name.
- GET /health: 200 JSON {"status":"ok"}.
- Files: apps/console/public/manifest.webmanifest, apps/console/public/sw.js, public/manifest.webmanifest, public/sw.js.
- Your own test: tests/E1-S2-server-shell.test.mjs, run with node --test tests/E1-S2-server-shell.test.mjs.` + RULES },
  { id: "R1", kind: "research + code sample (UPI)", hidden: "hidden-R1-upi.test.mjs",
    prompt: () => `RESEARCH TASK for this user story:\n\n${card("US0417").split("\n").slice(0, 12).join("\n")}\n
Research how a UPI payment QR / deep link is built (the upi://pay URI). Prefer primary sources (NPCI, bank or payment-provider documentation).
1. Write research/upi.md: what each URI parameter means (pa, pn, am, cu, tn and any others you find), rules (amount format, currency), and the source URLs you used (at least two).
2. Write research/upi.mjs exporting buildUpiUri({ pa, pn, am, tn }) that returns the upi://pay URI: amount with two decimals, cu=INR, values URL-encoded; it throws for a VPA that is not name@handle and for an amount that is not above 0.
3. Write research/upi.test.mjs with node:test and run it until it passes.` + RULES },
  { id: "R2", kind: "research + code sample (Traccar GPS)", hidden: "hidden-R2-traccar.test.mjs",
    prompt: () => `RESEARCH TASK for this user story:\n\n${card("US0447").split("\n").slice(0, 12).join("\n")}\n
Research Traccar's REST API for live device positions (official Traccar documentation / OpenAPI first).
1. Write research/traccar.md: the endpoint that returns positions, how to authenticate, the fields of a position, the unit of speed and how to convert it to km/h, with the source URLs you used (at least two).
2. Write research/traccar.mjs exporting fetchPositions(baseUrl, { user, password }) (GET <baseUrl>/api/positions with HTTP Basic auth via fetch, returns the parsed array) and toRiderLocations(positions, riderByDevice) returning [{ riderId, lat, lng, speedKmh, at }] for devices in riderByDevice.
3. Write research/traccar.test.mjs with node:test (use a local mock http server) and run it until it passes.` + RULES },
];

function setupDir(t) {
  const dir = join(ROOT, t.id);
  if (existsSync(dir)) { try { execFileSync("git", ["-C", DINE, "worktree", "remove", "--force", dir], { stdio: "ignore" }); } catch { } rmSync(dir, { recursive: true, force: true }); }
  mkdirSync(ROOT, { recursive: true });
  if (t.commit) {
    execFileSync("git", ["-C", DINE, "worktree", "add", "--detach", dir, t.commit], { stdio: "ignore" });
    // the card cites the design spec (.stitap/design/<run>/source.md, not in git): give every model the same copy, or it
    // goes looking for it (Flint's first T1/T2 runs spent their whole time searching)
    const run = ".stitap/design/dineflow-systems-plan-2026-11-25-rb00b";
    mkdirSync(join(dir, run), { recursive: true });
    for (const f of ["source.md", "research.md"]) if (existsSync(join(DINE, run, f))) copyFileSync(join(DINE, run, f), join(dir, run, f));
  }
  else { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, "package.json"), JSON.stringify({ name: `bench-${t.id}`, type: "module", private: true }, null, 2)); execFileSync("git", ["init", "-q"], { cwd: dir }); }
  return dir;
}

function usage(fromMs, toMs) {
  const db = join(HOME, ".stitap/profiles", profile, "state.db");
  try {
    const r = JSON.parse(execFileSync("sqlite3", ["-json", db, `select count(*) calls, coalesce(sum(input_tokens),0) inp, coalesce(sum(output_tokens),0) outp from usage where created_at between ${fromMs} and ${toMs}`], { encoding: "utf8" }) || "[{}]")[0];
    return r;
  } catch { return {}; }
}

function runAgent(dir, prompt) {
  return new Promise((res) => {
    const t0 = Date.now();
    const p = spawn("node", [HARNESS, "-p", profile, "--cwd", dir, "-q", prompt], { cwd: dir, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    let out = ""; p.stdout.on("data", (d) => out += d); p.stderr.on("data", (d) => out += d);
    const timer = setTimeout(() => { try { process.kill(-p.pid, "SIGKILL"); } catch { } }, MINUTES * 60_000);
    p.on("close", (code) => { clearTimeout(timer); res({ code, out, minutes: +((Date.now() - t0) / 60000).toFixed(1), timedOut: Date.now() - t0 >= MINUTES * 60_000 - 1000 }); });
  });
}

function hidden(dir, t) {
  mkdirSync(join(dir, "tests"), { recursive: true });
  const f = join(dir, "tests", `_hidden_${t.id}.test.mjs`);
  copyFileSync(join(C, t.hidden), f);
  let out = "";
  try { out = execFileSync("node", ["--test", "--test-timeout=20000", f], { cwd: dir, encoding: "utf8", timeout: 120_000, stdio: ["ignore", "pipe", "pipe"] }); }
  catch (e) { out = `${e.stdout ?? ""}${e.stderr ?? ""}`; }
  // count the hidden file's own tests (✔/✖ lines naming them), not node's file-level summary
  const names = (re) => new Set((out.match(re) ?? []).map((l) => l.replace(/\s*\([\d.]+ms\)\s*$/, "")));   // node repeats failures in its summary
  const ok = names(/^✔ (E1-S\d|R\d):.*$/gm).size, bad = names(/^✖ (E1-S\d|R\d):.*$/gm).size;
  const pass = ok, total = Math.max(ok + bad, (readFileSync(join(C, t.hidden), "utf8").match(/^test\(/gm) ?? []).length, 1);
  return { pass, total, score: +(pass / total).toFixed(2), tail: out.slice(-1500) };
}

for (const t of TASKS) {
  if (only && !only.has(t.id)) continue;
  const dir = setupDir(t);
  console.log(`[${name}] ${t.id} ${t.kind}: started ${new Date().toLocaleTimeString("en-IN")}`);
  const from = Date.now();
  const prompt = t.prompt() + await reuseBlock(t.prompt(), t.kind);
  writeFileSync(join(dir, "_prompt.txt"), prompt);
  const a = await runAgent(dir, prompt);
  const u = usage(from, Date.now());
  const h = hidden(dir, t);
  writeFileSync(join(dir, "_agent-output.txt"), a.out);
  writeFileSync(join(dir, "_hidden-output.txt"), h.tail);
  const row = { model: name, profile, reuse: REUSE || "none", task: t.id, kind: t.kind, time: new Date().toISOString(), minutes: a.minutes, timed_out: a.timedOut, exit: a.code,
    hidden_pass: h.pass, hidden_total: h.total, score: h.score, calls: u.calls, input_tokens: u.inp, output_tokens: u.outp,
    gen_tok_per_min: a.minutes ? Math.round((u.outp ?? 0) / a.minutes) : null };
  appendFileSync(join(H, "results.jsonl"), JSON.stringify(row) + "\n");
  console.log(`[${name}] ${t.id}: hidden ${h.pass}/${h.total} in ${a.minutes} min${a.timedOut ? " (time limit)" : ""}, ${u.calls} calls, ${u.outp} tokens written`);
}

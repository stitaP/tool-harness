/** The BuildBanyan playground: choose a team of agents, run the real swarm on a small project, watch the board.
 *  Runs in StackBlitz, in any container and on your own computer:  node server.mjs  */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { startPractice } from "./practice.mjs";
const HERE = dirname(fileURLToPath(import.meta.url)), here = (f) => join(HERE, f), BUILT = existsSync(here("harness.mjs"));
const { Runtime, runSwarm } = BUILT ? await import("./harness.mjs") : { ...(await import("../agent/dist/index.js")), ...(await import("../agent/dist/kanban/swarm.js")) };
export const JOBS = await Promise.all(["tip", "habits"].map(async (id) => (await import(`./jobs/${id}/job.mjs`)).default));
export const SKILLS = ["general", "backend", "ui", "docs"];
const IN_BROWSER = !!process.versions.webcontainer;   // StackBlitz: a model service must accept calls from a web page
const PROVIDERS = [
  ["openrouter", "OpenRouter", "https://openrouter.ai/api/v1"], ["google", "Google Gemini", "https://generativelanguage.googleapis.com/v1beta/openai"], ["groq", "Groq", "https://api.groq.com/openai/v1"],
  ["mistral", "Mistral", "https://api.mistral.ai/v1"], ["openai", "OpenAI", "https://api.openai.com/v1"], ["together", "Together AI", "https://api.together.xyz/v1"], ["cerebras", "Cerebras", "https://api.cerebras.ai/v1"],
  ["deepseek", "DeepSeek", "https://api.deepseek.com/v1"], ...(IN_BROWSER ? [] : [["nvidia", "NVIDIA", "https://integrate.api.nvidia.com/v1"]]),
].map(([id, name, url]) => ({ id, name, url }));
const UI = BUILT ? HERE : join(HERE, "..", "agent", "ui"), PROJECT = here("my-project"), MARK = join(PROJECT, ".playground");
const hasGit = (() => { try { return spawnSync("git", ["--version"]).status === 0; } catch { return false; } })();

/** The finished page as one document: its style and modules go inside it. The page runs in a sandbox, and in StackBlitz a
 *  sandboxed page cannot load files from this server. */
export function onePage(root = PROJECT) {
  const read = (f) => { const p = normalize(join(root, f)); return p.startsWith(root + sep) && existsSync(p) ? readFileSync(p, "utf8") : null; }, imports = {}, seen = new Set();
  const add = (f) => {
    if (seen.has(f)) return; seen.add(f); const code = read(f); if (code === null) return;
    const out = code.replace(/((?:\bfrom|\bimport)\s*\(?\s*)(["'])(\.{1,2}\/[^"']+)\2/g, (_, a, q, to) => { const t = normalize(join(dirname(f), to)).split(sep).join("/"); add(t); return `${a}${q}app/${t}${q}`; });
    imports[`app/${f}`] = `data:text/javascript;base64,${Buffer.from(out).toString("base64")}`;
  };
  const html = (read("index.html") ?? "").replace(/<link\b[^>]*href=["']?(?:\.\/)?([^"'\s>:]+\.css)["']?[^>]*>/gi, (tag, f) => { const css = read(f); return css === null ? tag : `<style>\n${css.replace(/<\/style/gi, "<\\/style")}\n</style>`; })
    .replace(/<script\b[^>]*src=["']?(?:\.\/)?([^"'\s>:]+\.m?js)["']?[^>]*>\s*<\/script>/gi, (tag, f) => { add(f); return imports[`app/${f}`] ? `<script type="module">import "app/${f}";</script>` : tag; });
  const map = `<script type="importmap">${JSON.stringify({ imports })}</script>`;
  return /<title/i.test(html) ? html.replace(/<title/i, () => `${map}<title`) : map + html;
}

/** Settings as YAML. Every value is quoted, so text from the page cannot change the meaning of the file. */
const yaml = (o, pad = "") => Object.entries(o).map(([k, v]) => v && typeof v === "object" && !Array.isArray(v) ? `${pad}${k}:\n${yaml(v, pad + "  ")}` : `${pad}${k}: ${JSON.stringify(v)}\n`).join("");

/** Check a team from the page: 1 to 6 agents, each with a name, something it is good at and how many cards it takes at once. */
export function readTeam(list, needModel) {
  if (!Array.isArray(list) || !list.length || list.length > 6) throw new Error("Choose 1 to 6 agents.");
  const out = {};
  for (const a of list) {
    const name = String(a?.name ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 20), model = String(a?.model ?? "").trim().slice(0, 120);
    if (!name) throw new Error("Give every agent a name.");
    if (Object.hasOwn(out, name) || ["default", "constructor", "prototype"].includes(name)) throw new Error(`Two agents cannot both be called ${name}.`);
    if (needModel && !model) throw new Error(`Choose a model for ${name}.`);
    const strengths = SKILLS.filter((s) => (a.strengths ?? []).includes(s)); if (!strengths.length) throw new Error(`Choose what ${name} is good at.`);
    out[name] = { model, strengths, max: Math.max(1, Math.min(3, Math.round(Number(a.max) || 1))) };
  }
  return out;
}

let run = null;   // the current or last run
const view = () => {
  if (!run) return null;
  if (run.rt) {
    const ids = new Map(run.job.cards.map((c) => [run.ids[c.id], c]));
    run.cards = run.rt.kanban.list().filter((c) => c.type !== "epic").map((c) => { const j = ids.get(c.id); return { id: j?.id ?? c.id, title: c.title, status: c.status, agent: c.assignee && c.assignee !== "default" ? c.assignee : "", files: j ? [j.file, ...(j.also ?? [])] : [], why: ["blocked", "review"].includes(c.status) ? String((c.comments ?? []).at(-1)?.text ?? "").slice(0, 400) : "" }; });
  }
  if (run.phase !== "running") for (const c of run.cards) if (c.status === "running") c.status = "ready";
  const { job, cards, log, phase, practice, note, startedAt, endedAt } = run;
  return { job: job.id, cards, log: log.slice(-60), phase, practice, note, seconds: Math.round(((endedAt ?? Date.now()) - startedAt) / 1000), page: phase !== "running" && existsSync(join(PROJECT, "index.html")) };
};

export async function startRun({ job: jobId, agents, provider, key }, { pace = 1 } = {}) {
  if (run?.phase === "running") throw new Error("The agents are still working. Stop them first.");
  const job = JOBS.find((j) => j.id === jobId); if (!job) throw new Error("Choose a project.");
  const service = provider && provider !== "practice" ? PROVIDERS.find((p) => p.id === provider) : null;
  if (provider && provider !== "practice" && !service) throw new Error("Choose a model service from the list.");
  if (service && !String(key ?? "").trim()) throw new Error("Enter your key, or choose practice agents.");
  const team = readTeam(agents, !!service);
  if (existsSync(PROJECT) && !existsSync(MARK)) throw new Error("The folder my-project was not made by the playground. Move it away first.");
  const me = run = { job, cards: [], log: [], ids: {}, phase: "running", practice: !service, note: "", startedAt: Date.now(), abort: new AbortController() };
  const say = (agent, text, kind = "") => { me.log.push({ at: Math.round((Date.now() - me.startedAt) / 1000), agent, text, kind }); };
  let fake, rt;
  try {
    rmSync(PROJECT, { recursive: true, force: true });
    const put = (f, s) => { mkdirSync(dirname(join(PROJECT, f)), { recursive: true }); writeFileSync(join(PROJECT, f), s); };
    put(".playground", "The playground replaces this folder at the start of every run.\n"); put(".stitap-protected", "tests/**\n"); put(".gitignore", ".stitap/\n.stitap-worktrees/\n.playground\nSTOP\n");
    put("package.json", JSON.stringify({ name: job.id, private: true, type: "module", scripts: { test: "node --test" } }, null, 2) + "\n");
    for (const c of job.cards) put(`tests/${c.id}.test.mjs`, c.test);
    fake = service ? null : await startPractice(job.cards, { pace });
    const base_url = service?.url ?? fake.url, first = Object.values(team)[0], KEY = "PLAYGROUND_KEY", home = mkdtempSync(join(tmpdir(), "buildbanyan-"));
    writeFileSync(join(home, "config.yaml"), yaml({
      model: { provider: "openai", base_url, name: first.model || "practice", api_key_env: KEY, ...(service ? {} : { context_window: 64000 }) }, approvals: { mode: "deny" }, curator: { enabled: false },
      kanban: { workers: Object.values(team).reduce((n, a) => n + a.max, 0), worktrees: hasGit, tutorials: false, enforce_commit_keys: false, max_attempts: 3, attempt_minutes: 10, test_timeout_s: 90 },
      agents: Object.fromEntries(Object.entries(team).map(([n, a]) => [n, { model: { provider: "openai", base_url, name: a.model || "practice", api_key_env: KEY }, swarm: { strengths: a.strengths, max_parallel: a.max } }])),
    }));
    rt = me.rt = await Runtime.create({ home, cwd: PROJECT });
    if (service) rt.cfg.env[KEY] = String(key).trim();   // in memory only: never in a file, never passed to the commands agents run
    const K = rt.kanban, board = K.boards.create(job.name, "", PROJECT); K.boards.use(board.id);
    const epic = K.create({ title: job.feature, type: "epic", board: board.id });
    for (const c of job.cards) {
      const files = [c.file, ...(c.also ?? [])];
      me.ids[c.id] = K.create({ title: c.title, parent: epic.key, board: board.id, cwd: PROJECT, status: "ready", depends_on: (c.needs ?? []).map((n) => me.ids[n]), test_cmd: `node --test tests/${c.id}.test.mjs`,
        body: `${c.body}\n\nWrite only: ${files.join(", ")}. The test tests/${c.id}.test.mjs is finished and locked: do not change it. Plain JavaScript modules, no packages.`, acceptance: [`node --test tests/${c.id}.test.mjs passes`] }).id;
    }
    rt.on("event", (e) => {
      const c = K.list().find((x) => x.session_id === e.sessionId); if (!c?.assignee) return;
      if (e.type === "tool_start") { const a = e.args ?? {}, f = String(a.path ?? a.file ?? "").replace(/^.*my-project\//, "").replace(/^.*\.stitap-worktrees\/[^/]+\//, ""); say(c.assignee, e.name === "write_file" || e.name === "patch" ? `writes ${f}` : e.name === "terminal" ? `runs ${String(a.command ?? "").slice(0, 80)}` : `uses ${e.name}${f ? ` on ${f}` : ""}`); }
      if (e.type === "tool_end" && e.name === "terminal") { const t = JSON.stringify(e.result ?? e.output ?? e.content ?? ""); if (/fail [1-9]|ERR_ASSERTION/.test(t)) say(c.assignee, `the test found a mistake in "${c.title}"`, "bad"); }
    });
    me.done = (async () => {
      try {
        const r = await runSwarm(rt, { board: job.name, project: PROJECT, intervalS: 1, probeS: 45, minutes: 25, signal: me.abort.signal, log: (l) => { const m = /✗ (\S+)/.exec(l); if (m) say(m[1], "does not answer, so it gets no cards", "bad"); const d = /✔ (US\d+) \(([^)]+)\)/.exec(l); if (d) say(d[2], `finished "${K.get(d[1])?.title ?? d[1]}": its test passes`, "good"); } });
        view(); const left = me.cards.filter((c) => c.status !== "done").length;
        me.phase = me.abort.signal.aborted ? "stopped" : left ? "stuck" : "done";
        if (me.phase === "stuck") me.note = /no healthy|answer/.test(r.reason) || !r.done ? "No card was finished. Check the key and the model names, then try again." : `${left} ${left === 1 ? "card is" : "cards are"} not finished. Another model may do better.`;
      } catch (e) { me.phase = "stuck"; me.note = String(e?.message ?? e).split("\n")[0].slice(0, 300); }
      finally { view(); me.endedAt = Date.now(); me.rt = null; try { rt.kanban.stopAll(); await rt.shutdown(); } catch { /* already closed */ } await fake?.close(); rmSync(home, { recursive: true, force: true }); }
    })();
  } catch (e) { me.phase = "stuck"; me.note = String(e?.message ?? e); me.endedAt = Date.now(); me.rt = null; await rt?.shutdown().catch(() => {}); await fake?.close(); throw e; }
  return me;
}
export function stopRun() { if (run?.phase === "running") { run.abort.abort(); run.rt?.kanban.stopAll(); } }

const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".md": "text/plain", ".json": "application/json" };
export async function serve({ port = Number(process.env.PORT ?? 3111), host = process.env.HOST ?? "127.0.0.1", pace } = {}) {
  const server = createServer(async (q, r) => {
    const json = (s, b) => { r.writeHead(s, { "content-type": "application/json", "cache-control": "no-store" }); r.end(JSON.stringify(b)); };
    const file = (f, extra = {}) => { r.writeHead(200, { "content-type": `${TYPES[extname(f)] ?? "text/plain"}; charset=utf-8`, "cache-control": "no-store", "x-content-type-options": "nosniff", ...extra }); r.end(readFileSync(f)); };
    try {
      const p = decodeURIComponent(new URL(q.url, "http://x").pathname);
      if (q.method === "GET" && p === "/") return file(here("index.html"));
      if (q.method === "GET" && ["/tokens.css", "/tree.js"].includes(p)) return file(join(UI, p.slice(1)));
      if (q.method === "GET" && p === "/api/state") return json(200, { jobs: JOBS.map(({ id, name, say, cards }) => ({ id, name, say, cards: cards.length })), skills: SKILLS, providers: PROVIDERS.map(({ id, name }) => ({ id, name })), online: IN_BROWSER, run: view() });
      if (q.method === "GET" && p.startsWith("/my-project/")) {
        const f = normalize(join(PROJECT, p.slice(12) || "index.html"));
        if (!f.startsWith(PROJECT + sep) || /[\\/]\.(?!playground)/.test(f.slice(PROJECT.length)) || !existsSync(f) || !statSync(f).isFile()) return json(404, { error: "not found" });
        // agents wrote this page: it runs in a sandbox and cannot reach the playground
        if (f === join(PROJECT, "index.html")) { r.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "sandbox allow-scripts" }); return r.end(onePage()); }
        return file(f, { "access-control-allow-origin": "*", "content-security-policy": "sandbox allow-scripts" });
      }
      if (q.method === "POST") {
        // only this page may start agents: another site cannot send JSON here without a permission this server never gives
        if (!/^application\/json/.test(q.headers["content-type"] ?? "")) return json(415, { error: "send JSON" });
        let raw = ""; for await (const c of q) { raw += c; if (raw.length > 20_000) return json(413, { error: "too long" }); } const b = JSON.parse(raw || "{}");
        if (p === "/api/run") { try { await startRun(b, { pace }); return json(200, { ok: true }); } catch (e) { return json(400, { error: e.message }); } }
        if (p === "/api/stop") { stopRun(); return json(200, { ok: true }); }
        if (p === "/api/models") {
          const s = PROVIDERS.find((x) => x.id === b.provider); if (!s) return json(400, { error: "Choose a model service." });
          const ask = (path) => fetch(`${s.url}/${path}`, { headers: { authorization: `Bearer ${String(b.key ?? "").trim()}` }, signal: AbortSignal.timeout(20_000) });
          // OpenRouter and NVIDIA list their models without a key: OpenRouter has its own key check, NVIDIA has none
          let x; try { if (s.id === "openrouter") x = await ask("key"); if (!x || x.ok) x = await ask("models"); } catch { return json(400, { error: `Could not reach ${s.name}.` }); }
          if (!x.ok) return json(400, { error: x.status === 401 || x.status === 403 || x.status === 400 ? `${s.name} did not accept this key.` : `${s.name} answered with error ${x.status}.` });
          const d = await x.json(); return json(200, { checked: s.id !== "nvidia", models: (d.data ?? d).map((m) => String(m.id ?? "").replace(/^models\//, "")).filter(Boolean).slice(0, 600) });
        }
      }
      json(404, { error: "not found" });
    } catch (e) { if (!r.headersSent) json(500, { error: String(e?.message ?? e) }); else r.end(); }
  });
  await new Promise((ok, no) => { server.once("error", no); server.listen(port, host, ok); });
  return { url: `http://localhost:${server.address().port}/`, close: async () => { stopRun(); await run?.done; server.closeAllConnections?.(); await new Promise((ok) => server.close(ok)); }, wait: () => run?.done };
}
if (process.argv[1] && normalize(process.argv[1]) === fileURLToPath(import.meta.url)) console.log(`\n  BuildBanyan playground: ${(await serve()).url}\n`);

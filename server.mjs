/** The BuildBanyan playground: the real app, with two sample boards and practice agents that need no key.
 *  Runs in StackBlitz, in a container and on your own computer:  node server.mjs
 *  The practice agents are not an AI (practice.mjs). Everything else, every screen included, is BuildBanyan itself. */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { startPractice } from "./practice.mjs";
const HERE = dirname(fileURLToPath(import.meta.url)), BUILT = existsSync(join(HERE, "harness.mjs"));
process.env.STITAP_RESOURCES ??= BUILT ? HERE : join(HERE, "..", "agent");   // where the app finds its screens and skills
const { Runtime, startServer } = BUILT ? await import("./harness.mjs") : { ...(await import("../agent/dist/index.js")), ...(await import("../agent/dist/server/http.js")) };
export const JOBS = await Promise.all(["tip", "habits"].map(async (id) => (await import(`./jobs/${id}/job.mjs`)).default));
const PROJECTS = join(HERE, "my-project"), MARK = join(PROJECTS, ".playground");
const hasGit = (() => { try { return spawnSync("git", ["--version"]).status === 0; } catch { return false; } })();
const CREW = { "practice-ui": [["ui"], 2], "practice-logic": [["backend"], 3], "practice-writer": [["docs", "general"], 1] };

/** StackBlitz leaves the app a narrow strip beside its editor. Only inside such a frame, Swarm Live starts with this link. */
const WIDE = `<script>if (self !== top) { const a = document.createElement("a"); a.href = location.href; a.target = "_blank"; a.rel = "noopener"; a.textContent = "Open BuildBanyan in its own window"; a.style.cssText = "display:block;padding:.9rem 1rem;background:var(--accent);color:var(--accent-ink);font:600 1rem var(--sans);text-align:center;text-decoration:none"; document.body.prepend(a); }</script>`;

/** Settings as YAML. Every value is quoted. */
const yaml = (o, pad = "") => Object.entries(o).map(([k, v]) => v && typeof v === "object" && !Array.isArray(v) ? `${pad}${k}:\n${yaml(v, pad + "  ")}` : `${pad}${k}: ${JSON.stringify(v)}\n`).join("");

/** One board per sample project: a feature with six cards, each with its finished, locked test. */
function addBoard(K, job) {
  const cwd = join(PROJECTS, job.id), put = (f, s) => { mkdirSync(dirname(join(cwd, f)), { recursive: true }); writeFileSync(join(cwd, f), s); }, ids = {};
  put(".stitap-protected", "tests/**\n"); put(".gitignore", ".stitap/\n.stitap-worktrees/\nSTOP\n"); put("package.json", JSON.stringify({ name: job.id, private: true, type: "module", scripts: { test: "node --test" } }, null, 2) + "\n");
  for (const c of job.cards) put(`tests/${c.id}.test.mjs`, c.test);
  const board = K.boards.create(job.name, job.say, cwd), epic = K.create({ title: job.feature, type: "epic", board: board.id });
  for (const c of job.cards) ids[c.id] = K.create({ title: c.title, parent: epic.key, board: board.id, cwd, status: "ready", depends_on: (c.needs ?? []).map((n) => ids[n]), test_cmd: `node --test tests/${c.id}.test.mjs`, acceptance: [`node --test tests/${c.id}.test.mjs passes`],
    body: `${c.body}\n\nWrite only: ${[c.file, ...(c.also ?? [])].join(", ")}. The test tests/${c.id}.test.mjs is finished and locked: do not change it. Plain JavaScript modules, no packages.` }).id;
  return board;
}

export async function serve({ port = Number(process.env.PORT ?? 3111), pace } = {}) {
  if (existsSync(PROJECTS) && !existsSync(MARK)) throw new Error("The folder my-project was not made by the playground. Move it away first.");
  rmSync(PROJECTS, { recursive: true, force: true }); mkdirSync(PROJECTS); writeFileSync(MARK, "The playground replaces this folder every time it starts.\n");
  const home = mkdtempSync(join(tmpdir(), "buildbanyan-")), fake = await startPractice(JOBS.flatMap((j) => j.cards), { pace }), model = (name) => ({ provider: "openai", base_url: fake.url, name, api_key_env: "PRACTICE_KEY" });
  writeFileSync(join(home, ".env"), "PRACTICE_KEY=no-key-needed\n");
  writeFileSync(join(home, "config.yaml"), yaml({
    model: { ...model("practice"), context_window: 64000 }, curator: { enabled: false }, kanban: { workers: 6, worktrees: hasGit, tutorials: false, enforce_commit_keys: false, max_attempts: 3, attempt_minutes: 10, test_timeout_s: 90 },
    agents: Object.fromEntries(Object.entries(CREW).map(([n, [strengths, max_parallel]]) => [n, { model: model(n), swarm: { enabled: true, strengths, max_parallel } }])),
  }));
  const rt = await Runtime.create({ home, cwd: PROJECTS }), boards = JOBS.map((j) => addBoard(rt.kanban, j)); rt.kanban.boards.use(boards[0].id);
  const app = await startServer(rt, { host: "127.0.0.1", port: 0 }), inner = new URL(app.url);
  // StackBlitz shows the app inside its own page and under its own host name. The app refuses both, for good reason, so this
  // small door passes requests on, and it lets the app be framed in StackBlitz only.
  const door = createServer((q, r) => {
    if (!process.versions.webcontainer && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(q.headers.host ?? "")) return r.writeHead(403).end();
    const headers = { ...q.headers, host: inner.host }, chunks = [], go = (body) => {
      if (body) headers["content-length"] = body.length;
      const up = request({ host: inner.hostname, port: inner.port, method: q.method, path: q.url, headers }, (a) => { const h = { ...a.headers }; if (process.versions.webcontainer) delete h["x-frame-options"];
        if (q.url.startsWith("/swarm") && /html/.test(h["content-type"] ?? "")) { delete h["content-length"]; const page = []; a.on("data", (c) => page.push(c)).on("end", () => { r.writeHead(a.statusCode, h); r.end(Buffer.concat(page).toString().replace("</body>", () => `${WIDE}</body>`)); }); return; }
        r.writeHead(a.statusCode, h); a.pipe(r); });
      up.on("error", () => { if (!r.headersSent) r.writeHead(502); r.end(); }); r.on("close", () => up.destroy()); if (body) up.end(body); else q.pipe(up);
    };
    // without git (StackBlitz) agents share one folder; the app would otherwise switch separate copies on
    if (!hasGit && q.method === "POST" && q.url.startsWith("/api/swarm/mode")) q.on("data", (c) => chunks.push(c)).on("end", () => { let b = Buffer.concat(chunks); try { b = Buffer.from(JSON.stringify({ ...JSON.parse(b), worktrees: false })); } catch { /* the app reports it */ } delete headers["transfer-encoding"]; go(b); });
    else go();
  });
  await new Promise((ok, no) => { door.once("error", no); door.listen(port, "127.0.0.1", ok); });
  return { url: `http://localhost:${door.address().port}`, token: app.token, rt, close: async () => { rt.kanban.stopAll(); door.closeAllConnections?.(); await new Promise((ok) => door.close(ok)); await app.close(); await rt.shutdown(); await fake.close(); rmSync(home, { recursive: true, force: true }); } };
}
if (process.argv[1] && normalize(process.argv[1]) === fileURLToPath(import.meta.url)) { const s = await serve(); console.log(`\n  BuildBanyan:  ${s.url}/\n  Swarm Live:   ${s.url}/swarm   (choose Start Swarm)\n`); }

// stitaP Control: a small always-on server (kept alive by launchd) that starts, stops and restarts the stitaP stack,
// gives a phone a real terminal (tmux, so sessions survive dropped connections), runs saved scripts and shows status.
// It is separate from stitaP on purpose: when stitaP dies, this keeps running and can bring it back.
//   node server.mjs                    serve (port 7430, 127.0.0.1 only unless config.json "listen" says otherwise)
//   node server.mjs set-password <pw>  change the login password
import { createServer, request as httpRequest } from "node:http";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync, createWriteStream, openSync, readSync, closeSync, unlinkSync, chmodSync } from "node:fs";
import { join, dirname, extname, resolve } from "node:path";
import { homedir, loadavg, uptime, totalmem } from "node:os";
import { randomBytes, scryptSync, timingSafeEqual, createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";

const run = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));
const HOME = homedir();
const AG = join(HOME, "Documents/AgenticAI");
const STITAP_ROOT = process.env.STITAP_ROOT || join(HOME, ".stitap");
const LAUNCHERS = join(HERE, "launchers");
const HARNESS_BIN = join(HOME, "Documents/GitHub/tool-harness/agent/bin/harness.mjs");
const DATA = join(HOME, ".stitap-control");
const RUNS = join(DATA, "runs");
const TMUX_CONF = join(HERE, "tmux.conf");
const EXIT_FILE = join(DATA, "stack.exit");
const STACK = "stitap";                     // tmux session that holds the launcher
const MODEL_PORT = 8081, HARNESS_PORT = 7420;
mkdirSync(RUNS, { recursive: true });

const readJson = (f, d) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return d; } };
const writeJson = (f, v) => { writeFileSync(f, JSON.stringify(v, null, 2), { mode: 0o600 }); };
const cfgFile = join(DATA, "config.json"), stateFile = join(DATA, "state.json"), scriptsFile = join(DATA, "scripts.json");
const cfg = readJson(cfgFile, {});
cfg.port ??= 7430;
cfg.listen ??= ["127.0.0.1"];
cfg.allowLan ??= false;

// ── password ──
const hashPw = (pw, salt = randomBytes(16).toString("hex")) => ({ salt, hash: scryptSync(pw, salt, 64).toString("hex") });
function setPassword(pw) { Object.assign(cfg, { pw: hashPw(pw) }); writeJson(cfgFile, cfg); }
if (process.argv[2] === "set-password") {
  const pw = process.argv[3] ?? "";
  if (pw.length < 8) { console.error("use at least 8 characters"); process.exit(1); }
  setPassword(pw); cfg.sessions = {}; writeJson(cfgFile, cfg);
  console.log("password changed; every phone must log in again"); process.exit(0);
}
if (!cfg.pw) {
  const words = randomBytes(12).toString("base64url").replace(/[-_]/g, "x");
  const pw = `${words.slice(0, 4)}-${words.slice(4, 8)}-${words.slice(8, 12)}-${words.slice(12, 16)}`;
  setPassword(pw);
  writeFileSync(join(DATA, "FIRST-PASSWORD.txt"), pw + "\n", { mode: 0o600 });
  console.log(`first run: password written to ${join(DATA, "FIRST-PASSWORD.txt")}`);
}
cfg.sessions ??= {};
writeJson(cfgFile, cfg);
const checkPw = (pw) => { const h = scryptSync(String(pw), cfg.pw.salt, 64); return timingSafeEqual(h, Buffer.from(cfg.pw.hash, "hex")); };
const sha = (s) => createHash("sha256").update(s).digest("hex");

// ── persistent state ──
const state = readJson(stateFile, {});
state.desired ??= "stopped";
state.launcher ??= "start-coder30b-chat.sh";
state.autoRestart ??= true;
state.keepAwake ??= true;
state.restarts ??= [];
state.events ??= [];
const saveState = () => writeJson(stateFile, state);
function event(text) { state.events.unshift({ at: Date.now(), text }); state.events = state.events.slice(0, 60); saveState(); console.log(new Date().toISOString(), text); }

// ── default scripts ──
const H = `node ${HARNESS_BIN}`;
if (!existsSync(scriptsFile)) writeJson(scriptsFile, [
  { id: "gpu-limit", name: "Raise GPU memory limit (once per boot, asks sudo password)", mode: "terminal", cwd: HOME, cmd: "sudo sysctl iogpu.wired_limit_mb=13312" },
  { id: "kanban-report", name: "Kanban report", mode: "job", cwd: HOME, cmd: `STITAP_ROOT=${STITAP_ROOT} ${H} kanban report` },
  { id: "kanban-list", name: "Kanban card list", mode: "job", cwd: HOME, cmd: `STITAP_ROOT=${STITAP_ROOT} ${H} kanban list` },
  { id: "serve-log", name: "Last 120 lines of the stitaP log", mode: "job", cwd: STITAP_ROOT, cmd: "tail -120 serve.log" },
  { id: "model-log", name: "Last 60 lines of the model log", mode: "job", cwd: STITAP_ROOT, cmd: "tail -60 model.log | cut -c1-220" },
  { id: "machine", name: "Memory, disk and top processes", mode: "job", cwd: HOME, cmd: "memory_pressure | tail -1; df -h / | tail -1; top -l 1 -o mem -n 8 -stats pid,command,mem,cpu | tail -9" },
  { id: "harness-build", name: "Build the harness", mode: "job", cwd: join(HOME, "Documents/GitHub/tool-harness/agent"), cmd: "npm run build" },
  { id: "harness-test", name: "Harness tests", mode: "job", cwd: join(HOME, "Documents/GitHub/tool-harness/agent"), cmd: "npm test 2>&1 | tail -40" },
]);

// ── helpers ──
const tmux = (...args) => run("tmux", ["-f", TMUX_CONF, ...args], { timeout: 8000 });
const hasSession = async (name) => { try { await tmux("has-session", "-t", `=${name}`); return true; } catch { return false; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
function httpGet(port, path, { token, timeout = 2500, method = "GET" } = {}) {
  return new Promise((res) => {
    const r = httpRequest({ host: "127.0.0.1", port, path, method, timeout, headers: token ? { authorization: `Bearer ${token}` } : {} }, (rs) => {
      let b = ""; rs.on("data", (d) => (b += d)); rs.on("end", () => { try { res({ status: rs.statusCode, body: JSON.parse(b) }); } catch { res({ status: rs.statusCode, body: b }); } });
    });
    r.on("error", () => res(null)); r.on("timeout", () => { r.destroy(); res(null); }); r.end();
  });
}
async function pidsOnPort(port) { try { const { stdout } = await run("lsof", ["-ti", `tcp:${port}`, "-sTCP:LISTEN"]); return stdout.split(/\s+/).filter(Boolean).map(Number); } catch { return []; } }
async function pgrep(name) { try { const { stdout } = await run("pgrep", ["-x", name]); return stdout.split(/\s+/).filter(Boolean).map(Number); } catch { return []; } }
const harnessToken = () => { try { return readFileSync(join(STITAP_ROOT, "server.token"), "utf8").trim(); } catch { return ""; } };
const launchers = () => (existsSync(LAUNCHERS) ? readdirSync(LAUNCHERS) : []).filter((f) => /^start-.*\.sh$/.test(f)).sort();

// ── stack control ──
let busy = "";
async function modelUp() { const r = await httpGet(MODEL_PORT, "/health"); return !!(r && r.status === 200); }
async function harnessUp() { const r = await httpGet(HARNESS_PORT, "/api/health"); return !!(r && r.status === 200); }

async function startStack(why = "start") {
  if (!launchers().includes(state.launcher)) throw new Error(`launcher not found: ${state.launcher}`);
  if ((await pidsOnPort(MODEL_PORT)).length || (await pidsOnPort(HARNESS_PORT)).length || (await pgrep("llama-server")).length)
    throw new Error("stitaP or the model server is already running. Use Restart, or Stop first.");
  try { unlinkSync(EXIT_FILE); } catch {}
  if (await hasSession(STACK)) await tmux("kill-session", "-t", `=${STACK}`);
  const inner = `cd ${q(LAUNCHERS)}; bash ${q(state.launcher)}; code=$?; echo "$code $(date +%s)" > ${q(EXIT_FILE)}; echo; echo "[launcher exited with code $code. Use Start or Restart on the control page]"; exec zsh -l`;
  await tmux("new-session", "-d", "-s", STACK, "-x", "160", "-y", "45", "-c", AG, "bash", "-c", inner);
  Object.assign(state, { desired: "running", startedAt: Date.now() });
  event(`${why}: ${state.launcher}`);
}

async function stopStack(why = "stop") {
  state.desired = "stopped"; saveState();
  for (const pid of await pidsOnPort(HARNESS_PORT)) try { process.kill(pid, "SIGTERM"); } catch {}
  for (const pid of await pgrep("llama-server")) try { process.kill(pid, "SIGTERM"); } catch {}   // one signal: a second one makes llama.cpp abort
  for (let i = 0; i < 30; i++) {
    if (!(await pidsOnPort(HARNESS_PORT)).length && !(await pgrep("llama-server")).length) break;
    await sleep(1000);
  }
  for (const pid of [...(await pidsOnPort(HARNESS_PORT)), ...(await pgrep("llama-server"))]) try { process.kill(pid, "SIGKILL"); } catch {}
  if (await hasSession(STACK)) await tmux("kill-session", "-t", `=${STACK}`).catch(() => {});
  try { unlinkSync(EXIT_FILE); } catch {}
  event(why);
}

async function restartHarness(why = "restart stitaP only (model kept)") {
  for (const pid of await pidsOnPort(HARNESS_PORT)) try { process.kill(pid, "SIGTERM"); } catch {}
  for (let i = 0; i < 15 && (await pidsOnPort(HARNESS_PORT)).length; i++) await sleep(1000);
  const cmd = `cd ${q(HOME)}; STITAP_ROOT=${q(STITAP_ROOT)} node ${q(HARNESS_BIN)} serve --port ${HARNESS_PORT} 2>&1 | tee -a ${q(join(STITAP_ROOT, "serve.log"))}; exec zsh -l`;
  if (!(await hasSession(STACK))) await tmux("new-session", "-d", "-s", STACK, "-x", "160", "-y", "45", "bash", "-c", cmd);
  else { await tmux("kill-window", "-t", `=${STACK}:harness`).catch(() => {}); await tmux("new-window", "-d", "-t", `=${STACK}:`, "-n", "harness", "bash", "-c", cmd); }
  state.harnessRestartedAt = Date.now();
  event(why);
}

async function withLock(name, fn) {
  if (busy) throw new Error(`busy: ${busy}`);
  busy = name;
  try { return await fn(); } finally { busy = ""; }
}

// ── watchdog: brings stitaP back when it stops by itself ──
let harnessDownChecks = 0;
async function watchdog() {
  if (busy || state.desired !== "running") { harnessDownChecks = 0; return; }
  const exited = existsSync(EXIT_FILE), session = await hasSession(STACK);
  if (exited || !session) {
    const ranFor = Date.now() - (state.startedAt ?? 0);
    const recent = state.restarts.filter((t) => Date.now() - t < 30 * 60_000);
    const code = exited ? readFileSync(EXIT_FILE, "utf8").split(" ")[0] : "?";
    if (!state.autoRestart) { state.desired = "stopped"; return event(`stitaP stopped by itself (exit ${code}); auto-restart is off`); }
    if (ranFor < 90_000) { state.desired = "stopped"; return event(`launcher failed at start (exit ${code}). Open the "stitap" terminal to read why, fix it, then press Start`); }
    if (recent.length >= 3) { state.desired = "stopped"; return event("stitaP stopped 3 times in 30 minutes: auto-restart paused. Check the model log"); }
    state.restarts = [...recent, Date.now()];
    event(`stitaP stopped by itself (exit ${code}); restarting`);
    await withLock("auto-restart", async () => { await stopStack("clean up before auto-restart"); await startStack("auto-restart"); }).catch((e) => event(`auto-restart failed: ${e.message}`));
    return;
  }
  // model alive but the stitaP server gone: restart just the server
  const settled = Date.now() - Math.max(state.startedAt ?? 0, state.harnessRestartedAt ?? 0) > 180_000;
  if (settled && (await modelUp()) && !(await harnessUp())) harnessDownChecks++; else harnessDownChecks = 0;
  if (harnessDownChecks >= 3 && state.autoRestart) {
    harnessDownChecks = 0;
    await withLock("restart stitaP", () => restartHarness("stitaP server stopped while the model was up; restarting the server")).catch((e) => event(`restart failed: ${e.message}`));
  }
}
setInterval(() => watchdog().catch((e) => console.error("watchdog", e)), 15_000);

// ── keep the Mac awake ──
let caff = null;
function keepAwake() {
  if (state.keepAwake && !caff) { caff = spawn("caffeinate", ["-ims", "-w", String(process.pid)], { stdio: "ignore" }); caff.on("exit", () => (caff = null)); }
  if (!state.keepAwake && caff) { caff.kill(); caff = null; }
}
keepAwake();

// ── status ──
let machineCache = { at: 0, v: null };
async function machine() {
  if (Date.now() - machineCache.at < 5000) return machineCache.v;
  const v = { load: loadavg().map((x) => +x.toFixed(2)), uptime: uptime(), memTotal: totalmem() };
  try { const { stdout } = await run("memory_pressure", [], { timeout: 4000 }); const m = /free percentage:\s*(\d+)%/.exec(stdout); if (m) v.memFreePct = +m[1]; } catch {}
  try {
    const { stdout } = await run("vm_stat"); const page = +(/page size of (\d+)/.exec(stdout)?.[1] ?? 16384);
    const g = (k) => +(new RegExp(`${k}:\\s+(\\d+)`).exec(stdout)?.[1] ?? 0) * page;
    v.mem = { wired: g("Pages wired down"), active: g("Pages active"), inactive: g("Pages inactive"), free: g("Pages free"), compressed: g("Pages occupied by compressor") };
  } catch {}
  try { const { stdout } = await run("df", ["-k", "/System/Volumes/Data"]); const p = stdout.trim().split("\n")[1].split(/\s+/); v.disk = { total: +p[1] * 1024, free: +p[3] * 1024 }; } catch {}
  try { const { stdout } = await run("sysctl", ["-n", "iogpu.wired_limit_mb"]); v.gpuLimitMb = +stdout.trim(); } catch {}
  try { const pids = await pgrep("llama-server"); if (pids.length) { const { stdout } = await run("ps", ["-o", "rss=", "-p", String(pids[0])]); v.modelRss = +stdout.trim() * 1024; } } catch {}
  // power-cut readiness: does the Mac come back on, log in, and start everything by itself?
  try {
    const { stdout } = await run("pmset", ["-g"]);
    const num = (k) => +(new RegExp(`^\\s*${k}\\s+(\\d+)`, "m").exec(stdout)?.[1] ?? -1);
    let autoLogin = "";
    try { autoLogin = (await run("defaults", ["read", "/Library/Preferences/com.apple.loginwindow", "autoLoginUser"])).stdout.trim(); } catch {}
    v.power = {
      autorestart: num("autorestart") === 1, sleepOff: num("sleep") === 0, autoLogin,
      gpuAtBoot: existsSync("/Library/LaunchDaemons/com.stitap.gpulimit.plist"),
      service: existsSync(join(HOME, "Library/LaunchAgents/com.stitap.control.plist")),
    };
  } catch {}
  machineCache = { at: Date.now(), v };
  return v;
}
let ctxCache = 0;
async function status() {
  const [m, h, session, mach] = await Promise.all([modelUp(), harnessUp(), hasSession(STACK), machine()]);
  if (m && !ctxCache) { const p = await httpGet(MODEL_PORT, "/props"); ctxCache = p?.body?.default_generation_settings?.n_ctx ?? 0; }
  if (!m) ctxCache = 0;
  let kanban = null;
  if (h) { const r = await httpGet(HARNESS_PORT, "/api/kanban/live", { token: harnessToken(), timeout: 4000 }); if (r?.status === 200) kanban = r.body; }
  const exited = existsSync(EXIT_FILE);
  const stack = m && h ? "running" : busy ? busy : state.desired === "running" && !exited ? (m || h ? "partly up" : "starting") : m || h ? "partly up" : "stopped";
  return {
    now: Date.now(), busy, stack, model: { up: m, ctx: ctxCache }, harness: { up: h, url: `http://127.0.0.1:${HARNESS_PORT}/` }, session,
    desired: state.desired, launcher: state.launcher, launchers: launchers(), autoRestart: state.autoRestart, keepAwake: state.keepAwake,
    startedAt: state.startedAt ?? null, events: state.events.slice(0, 20), machine: mach, kanban,
  };
}

// ── scripts (jobs run in the background with a log; terminal scripts open a tmux session) ──
const scripts = () => readJson(scriptsFile, []);
const runsIndex = join(DATA, "runs.json");
const runs = readJson(runsIndex, []);
for (const r of runs) if (r.status === "running") r.status = "lost";   // this server restarted while it ran
const live = new Map();
const saveRuns = () => writeJson(runsIndex, runs.slice(0, 80));
function runJob(s) {
  const id = `${Date.now().toString(36)}-${randomBytes(2).toString("hex")}`, log = join(RUNS, `${id}.log`);
  const out = createWriteStream(log);
  out.write(`$ ${s.cmd}\n(in ${s.cwd || HOME})\n\n`);
  const child = spawn("/bin/zsh", ["-lc", s.cmd], { cwd: existsSync(s.cwd || "") ? s.cwd : HOME, detached: true, env: { ...process.env, TERM: "dumb", NO_COLOR: "1" } });
  const rec = { id, script: s.id, name: s.name, cmd: s.cmd, startedAt: Date.now(), status: "running", code: null };
  runs.unshift(rec); live.set(id, child); saveRuns();
  child.stdout.pipe(out, { end: false }); child.stderr.pipe(out, { end: false });
  child.on("close", (code, sig) => { Object.assign(rec, { status: code === 0 ? "ok" : "failed", code: code ?? sig, endedAt: Date.now() }); out.end(`\n[exit ${code ?? sig}]\n`); live.delete(id); saveRuns(); });
  child.on("error", (e) => { Object.assign(rec, { status: "failed", code: e.message, endedAt: Date.now() }); live.delete(id); saveRuns(); });
  return rec;
}
function readLog(id, from = 0) {
  const f = join(RUNS, `${id.replace(/[^a-z0-9-]/gi, "")}.log`);
  if (!existsSync(f)) return { text: "", size: 0 };
  const size = statSync(f).size, start = Math.max(from, size - 400_000), len = Math.max(0, size - start);
  const buf = Buffer.alloc(len), fd = openSync(f, "r"); readSync(fd, buf, 0, len, start); closeSync(fd);
  return { text: buf.toString("utf8"), size, from: start };
}

// ── terminals (tmux sessions) ──
const safeName = (s) => String(s || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
async function listTerms() {
  try {
    const { stdout } = await tmux("list-sessions", "-F", "#{session_name}\t#{session_windows}\t#{session_attached}\t#{session_created}\t#{pane_current_command}\t#{pane_current_path}");
    return stdout.trim().split("\n").filter(Boolean).map((l) => { const [name, windows, attached, created, cmd, cwd] = l.split("\t"); return { name, windows: +windows, attached: +attached, created: +created * 1000, cmd, cwd }; });
  } catch { return []; }
}
async function newTerm({ name, cwd, kind, cmd }) {
  const n = safeName(name) || `${kind || "shell"}-${Date.now().toString(36).slice(-4)}`;
  if (await hasSession(n)) return n;
  const dir = cwd && existsSync(cwd) ? resolve(cwd) : HOME;
  const command = kind === "claude" ? "claude; exec zsh -l" : cmd ? `${cmd}; echo; echo '[finished. This is a normal shell now]'; exec zsh -l` : "exec zsh -l";
  await tmux("new-session", "-d", "-s", n, "-x", "120", "-y", "40", "-c", dir, "zsh", "-lc", command);
  return n;
}

// ── http ──
const sessions = cfg.sessions; // sha(token) -> { created, ua }
const failures = [];
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const STATIC = {
  "/vendor/xterm.js": join(HERE, "node_modules/@xterm/xterm/lib/xterm.js"),
  "/vendor/xterm.css": join(HERE, "node_modules/@xterm/xterm/css/xterm.css"),
  "/vendor/addon-fit.js": join(HERE, "node_modules/@xterm/addon-fit/lib/addon-fit.js"),
};
const cookieToken = (req) => /(?:^|;\s*)sc_session=([A-Za-z0-9_-]+)/.exec(req.headers.cookie ?? "")?.[1] ?? "";
const loggedIn = (req) => { const t = cookieToken(req); return !!t && !!sessions[sha(t)]; };
const isLoopback = (a) => a === "127.0.0.1" || a === "::1";
const isTailnet = (a) => /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(a) || a.toLowerCase().startsWith("fd7a:115c:a1e0:");
const isLan = (a) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a);
function networkOk(req) {
  const a = String(req.socket.remoteAddress ?? "").replace(/^::ffff:/, "");
  return isLoopback(a) || isTailnet(a) || (cfg.allowLan && isLan(a));
}
// Origin must be this site, or a host listed exactly in config.json "origins" (e.g. "ps-mac-mini.tail1234.ts.net").
const sameOrigin = (req) => { const o = req.headers.origin; if (!o) return true; try { const h = new URL(o).host; return h === req.headers.host || (cfg.origins ?? []).includes(h); } catch { return false; } };
function send(res, code, v, headers = {}) { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store", ...headers }); res.end(JSON.stringify(v)); }
function body(req) {
  return new Promise((ok, bad) => { let b = ""; req.on("data", (d) => { b += d; if (b.length > 1e6) { bad(new Error("too large")); req.destroy(); } }); req.on("end", () => { try { ok(b ? JSON.parse(b) : {}); } catch { bad(new Error("bad json")); } }); });
}

// ── the full stitaP dashboard, proxied under /agent/ (behind this page's login; the agent token is added here) ──
const HOP = new Set(["host", "cookie", "origin", "referer", "connection", "keep-alive", "proxy-connection", "upgrade", "te", "trailer", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "tailscale-user-login", "tailscale-user-name", "tailscale-user-profile-pic", "tailscale-headers-info"]);
const agentDown = (res) => {
  res.writeHead(502, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
  res.end(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>stitaP agent is not running</title>
<body style="font:16px/1.5 system-ui;margin:0;padding:24px;background:#0d1314;color:#e6eef0"><h2>The stitaP agent is not running</h2>
<p>Start it from the Control page (Status › Start, or “Restart agent server only” when the model is up), then come back.</p>
<p><a href="/" style="color:#7fd1c7">⌂ Open stitaP Control</a> · <a href="" style="color:#7fd1c7">Try again</a></p></body>`);
};
function proxyAgent(req, res, url) {
  if (!loggedIn(req)) {
    if (req.method === "GET" && !url.pathname.startsWith("/agent/api/")) { res.writeHead(302, { location: `/?next=${encodeURIComponent(url.pathname + url.search)}` }).end(); return; }
    return send(res, 401, { error: "login required" });
  }
  if (req.method !== "GET" && req.method !== "HEAD" && !sameOrigin(req)) return send(res, 403, { error: "bad origin" });
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) if (!HOP.has(k)) headers[k] = v;
  headers.host = `127.0.0.1:${HARNESS_PORT}`;
  const tok = harnessToken(); if (tok) headers["x-stitap-token"] = tok;
  const up = httpRequest({ host: "127.0.0.1", port: HARNESS_PORT, path: url.pathname.slice("/agent".length) + url.search, method: req.method, headers }, (ur) => {
    const h = { ...ur.headers }; delete h.connection; delete h["keep-alive"];
    res.writeHead(ur.statusCode ?? 502, h);
    if (/event-stream/.test(String(ur.headers["content-type"] ?? ""))) res.flushHeaders?.();
    ur.pipe(res);
  });
  up.on("error", () => { if (!res.headersSent) { if (req.method === "GET" && !url.pathname.startsWith("/agent/api/")) agentDown(res); else send(res, 502, { error: "the stitaP agent is not running" }); } else res.destroy(); });
  res.on("close", () => up.destroy());
  req.pipe(up);
}

const handler = async (req, res) => {
  if (!networkOk(req)) { res.writeHead(403).end("forbidden network"); return; }
  const url = new URL(req.url ?? "/", "http://x"), p = url.pathname;
  if (p === "/agent") { res.writeHead(302, { location: `/agent/${url.search}` }).end(); return; }
  if (p.startsWith("/agent/")) return proxyAgent(req, res, url);
  res.setHeader("x-frame-options", "DENY");
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("referrer-policy", "no-referrer");
  try {
    if (req.method === "GET" && !p.startsWith("/api/")) {
      const file = STATIC[p] ?? join(HERE, "public", p === "/" ? "index.html" : p.replace(/\.\./g, ""));
      if (!file.startsWith(HERE) || !existsSync(file) || statSync(file).isDirectory()) { res.writeHead(404).end("not found"); return; }
      res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream", "cache-control": "no-cache", ...(p === "/sw.js" ? { "service-worker-allowed": "/" } : {}),
        "content-security-policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:; img-src 'self' data:" });
      res.end(readFileSync(file)); return;
    }
    if (req.method !== "GET" && (!sameOrigin(req) || req.headers["x-sc"] !== "1")) return send(res, 403, { error: "bad origin" });

    if (p === "/api/login" && req.method === "POST") {
      const recent = failures.filter((t) => Date.now() - t < 15 * 60_000);
      failures.splice(0, failures.length, ...recent);
      if (recent.length >= 8) return send(res, 429, { error: "Too many wrong passwords. Wait 15 minutes." });
      const b = await body(req);
      if (!checkPw(b.password ?? "")) { failures.push(Date.now()); await sleep(800); return send(res, 401, { error: "Wrong password" }); }
      const t = randomBytes(32).toString("base64url");
      sessions[sha(t)] = { created: Date.now(), ua: String(req.headers["user-agent"] ?? "").slice(0, 120) }; writeJson(cfgFile, cfg);
      return send(res, 200, { ok: true }, { "set-cookie": `sc_session=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${60 * 60 * 24 * 30}` });
    }
    if (!loggedIn(req)) return send(res, 401, { error: "login required" });

    if (p === "/api/logout" && req.method === "POST") { delete sessions[sha(cookieToken(req))]; writeJson(cfgFile, cfg); return send(res, 200, { ok: true }, { "set-cookie": "sc_session=; Path=/; Max-Age=0" }); }
    if (p === "/api/password" && req.method === "POST") {
      const b = await body(req);
      if (!checkPw(b.current ?? "")) return send(res, 401, { error: "Current password is wrong" });
      if (String(b.next ?? "").length < 8) return send(res, 400, { error: "Use at least 8 characters" });
      cfg.pw = hashPw(b.next); for (const k of Object.keys(sessions)) if (k !== sha(cookieToken(req))) delete sessions[k];
      writeJson(cfgFile, cfg); try { unlinkSync(join(DATA, "FIRST-PASSWORD.txt")); } catch {}
      return send(res, 200, { ok: true });
    }
    if (p === "/api/status") return send(res, 200, await status());

    // stack
    const act = /^\/api\/stack\/(start|stop|restart|restart-server)$/.exec(p);
    if (act && req.method === "POST") {
      const b = await body(req);
      if (b.launcher && launchers().includes(b.launcher)) { state.launcher = b.launcher; saveState(); }
      const fn = { start: () => startStack(), stop: () => stopStack(), restart: async () => { await stopStack("stop for restart"); await startStack("restart"); }, "restart-server": () => restartHarness() }[act[1]];
      withLock(act[1], fn).catch((e) => event(`${act[1]} failed: ${e.message}`));
      await sleep(400);
      return send(res, 202, { ok: true });
    }
    if (p === "/api/settings" && req.method === "POST") {
      const b = await body(req);
      if (typeof b.autoRestart === "boolean") state.autoRestart = b.autoRestart;
      if (typeof b.keepAwake === "boolean") { state.keepAwake = b.keepAwake; keepAwake(); }
      if (b.launcher && launchers().includes(b.launcher)) state.launcher = b.launcher;
      saveState(); return send(res, 200, { ok: true });
    }
    const kb = /^\/api\/kanban\/(dispatch|stop|resume)$/.exec(p);
    if (kb && req.method === "POST") {
      const r = await httpGet(HARNESS_PORT, `/api/kanban/${kb[1]}`, { token: harnessToken(), method: "POST", timeout: 15000 });
      if (!r) return send(res, 502, { error: "stitaP is not answering" });
      event(`kanban ${kb[1]}`); return send(res, r.status ?? 200, r.body);
    }

    // scripts
    if (p === "/api/scripts" && req.method === "GET") return send(res, 200, { scripts: scripts(), runs: runs.slice(0, 30) });
    if (p === "/api/scripts" && req.method === "POST") {
      const b = await body(req), list = scripts();
      const s = { id: safeName(b.id) || `s-${Date.now().toString(36)}`, name: String(b.name ?? "").trim().slice(0, 120), cmd: String(b.cmd ?? "").trim(), cwd: String(b.cwd ?? "").trim() || HOME, mode: b.mode === "terminal" ? "terminal" : "job" };
      if (!s.name || !s.cmd) return send(res, 400, { error: "A script needs a name and a command" });
      const i = list.findIndex((x) => x.id === s.id); if (i >= 0) list[i] = s; else list.push(s);
      writeJson(scriptsFile, list); return send(res, 200, { ok: true, script: s });
    }
    let m = /^\/api\/scripts\/([A-Za-z0-9_-]+)(\/run)?$/.exec(p);
    if (m && req.method === "DELETE") { writeJson(scriptsFile, scripts().filter((x) => x.id !== m[1])); return send(res, 200, { ok: true }); }
    if (m && m[2] && req.method === "POST") {
      const s = scripts().find((x) => x.id === m[1]); if (!s) return send(res, 404, { error: "no such script" });
      if (s.mode === "terminal") return send(res, 200, { terminal: await newTerm({ name: `run-${s.id}`, cwd: s.cwd, cmd: s.cmd }) });
      return send(res, 200, { run: runJob(s) });
    }
    m = /^\/api\/runs\/([a-z0-9-]+)(\/log|\/stop)?$/.exec(p);
    if (m && m[2] === "/log") return send(res, 200, { ...readLog(m[1], Number(url.searchParams.get("from")) || 0), run: runs.find((r) => r.id === m[1]) ?? null });
    if (m && m[2] === "/stop" && req.method === "POST") { const c = live.get(m[1]); if (c) try { process.kill(-c.pid, "SIGTERM"); } catch {} return send(res, 200, { ok: true }); }

    // terminals
    if (p === "/api/terms" && req.method === "GET") return send(res, 200, { terms: await listTerms(), dirs: [HOME, AG, join(HOME, "Documents/GitHub/tool-harness/agent"), STITAP_ROOT].filter(existsSync) });
    if (p === "/api/terms" && req.method === "POST") { const b = await body(req); return send(res, 200, { name: await newTerm(b) }); }
    m = /^\/api\/terms\/([A-Za-z0-9_-]+)$/.exec(p);
    if (m && req.method === "DELETE") {
      if (m[1] === STACK) return send(res, 400, { error: "Use Stop to end the stitaP session" });
      await tmux("kill-session", "-t", `=${m[1]}`).catch(() => {}); return send(res, 200, { ok: true });
    }
    return send(res, 404, { error: "not found" });
  } catch (e) {
    return send(res, 500, { error: e.message });
  }
};

// ── terminal websocket: /ws/term?s=<tmux session> ──
const wss = new WebSocketServer({ noServer: true, maxPayload: 1 << 20 });
const upgrade = async (req, socket, head) => {
  const url = new URL(req.url ?? "/", "http://x");
  if (!networkOk(req) || !sameOrigin(req) || !loggedIn(req) || url.pathname !== "/ws/term") { socket.write("HTTP/1.1 403 Forbidden\r\n\r\n"); socket.destroy(); return; }
  const name = safeName(url.searchParams.get("s")) || "main";
  const cols = Math.min(400, Math.max(20, Number(url.searchParams.get("c")) || 80)), rows = Math.min(200, Math.max(5, Number(url.searchParams.get("r")) || 24));
  if (!(await hasSession(name))) await newTerm({ name }).catch(() => {});
  wss.handleUpgrade(req, socket, head, (ws) => {
    const child = spawn("python3", [join(HERE, "pty-bridge.py"), String(cols), String(rows), "tmux", "-f", TMUX_CONF, "attach-session", "-t", `=${name}`],
      { stdio: ["pipe", "pipe", "pipe", "pipe"], env: { ...process.env, TERM: "xterm-256color", LANG: process.env.LANG || "en_US.UTF-8" } });
    child.stdout.on("data", (d) => { if (ws.readyState === 1) ws.send(d); });
    child.stderr.on("data", (d) => { if (ws.readyState === 1) ws.send(d); });
    child.on("exit", () => { if (ws.readyState === 1) ws.close(1000, "ended"); });
    ws.on("message", (raw, isBinary) => {
      if (isBinary) { child.stdin.write(raw); return; }
      let msg; try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (msg.t === "i" && typeof msg.d === "string") child.stdin.write(msg.d);
      else if (msg.t === "r") child.stdio[3].write(`${Math.floor(msg.c)} ${Math.floor(msg.r)}\n`);
    });
    const ping = setInterval(() => { if (ws.readyState === 1) ws.ping(); }, 25_000);
    ws.on("close", () => { clearInterval(ping); try { child.stdin.end(); child.kill("SIGTERM"); } catch {} });
  });
};

for (const host of cfg.listen) {
  const server = createServer(handler);
  server.on("upgrade", upgrade);
  server.on("error", (e) => console.error(`cannot listen on ${host}:${cfg.port}: ${e.message}`));
  server.listen(cfg.port, host, () => console.log(`stitaP Control on http://${host}:${cfg.port}/`));
}
process.on("SIGTERM", () => { caff?.kill(); process.exit(0); });

#!/usr/bin/env node
/**
 * stitaP starter — one command to check this machine and start the agent's web chat.
 *
 *   ./start.sh                      checks, builds the agent if its sources changed, then starts the web chat
 *   ./start.sh --model <file.gguf>  same, on a local model file that the harness runs itself (agent/scripts/start-local.mjs)
 *   ./start.sh check                only the checks; exits 1 when a required one fails
 *   ./start.sh setup                choose a model server or cloud API (Ollama, LM Studio, OpenAI, Anthropic, …)
 *   ./start.sh chat                 terminal chat instead of the web chat
 *   ./start.sh doctor               the agent's own diagnosis (model reachable, tool calling, browser, …)
 *   ./start.sh engine setup         prepare the harness to run model files; the first --model start does this by itself (agent/scripts/engine.mjs)
 *
 * Options: --engine harness|llama (what runs a --model file: the harness itself, or llama.cpp), --no-open (do not open a browser), --port <n> (web chat port, default 7420), -p/--profile <name>.
 * Windows: .\start.ps1 with the same arguments. Everything here uses Node built-ins only.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync, mkdirSync, accessSync, constants } from "node:fs";
import { createServer } from "node:net";
import { homedir, platform } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";

const AGENT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = resolve(AGENT, "..");
const HARNESS = join(AGENT, "bin", "harness.mjs");
const isWin = platform() === "win32";
const env = process.env;
const HOME = env.STITAP_ROOT ?? join(homedir(), ".stitap");

// ── arguments ──
const argv = process.argv.slice(2);
const flag = (name) => { const i = argv.indexOf(name); if (i < 0) return undefined; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const noOpen = argv.includes("--no-open"); if (noOpen) argv.splice(argv.indexOf("--no-open"), 1);
const help = argv.includes("--help") || argv.includes("-h");
const modelArg = flag("--model") ?? env.STITAP_MODEL;
const engine = (argv[0] === "engine" ? undefined : flag("--engine") ?? env.ENGINE)?.replace(/^rie$/, "harness") ?? "harness";
const port = Number(flag("--port") ?? env.UI_PORT ?? 7420);
const profile = flag("--profile") ?? flag("-p") ?? env.STITAP_PROFILE;
const P = profile ? ["-p", profile] : [];
const command = argv[0] ?? "start";

if (help) {
  console.log(`stitaP starter

  ./start.sh                      check this machine, build the agent if needed, start the web chat
  ./start.sh --model <file.gguf>  run a model file and start on it (the first time also prepares the harness, a few minutes)
  ./start.sh engine setup         do that preparation now (needs Rust: https://rustup.rs)
  ./start.sh engine status | run <file.gguf> "prompt"
  ./start.sh check                checks only (exit 1 if a required check fails)
  ./start.sh setup                choose a model server or cloud API
  ./start.sh chat                 terminal chat
  ./start.sh doctor               the agent's diagnosis

Options: --engine llama (use llama.cpp for the model file)  --no-open  --port <n> (default 7420)  -p/--profile <name> (a named set of settings, e.g. one per model)
Settings and chats are kept in ${HOME} (change with STITAP_ROOT).
Guide: https://stitap.github.io/buildbanyan/guides/#getting-started`);
  process.exit(0);
}
if (!["harness", "llama"].includes(engine)) { console.error(`unknown engine "${engine}": harness or llama`); process.exit(2); }
if (command === "engine") {
  const { engineCommand } = await import("./engine.mjs");
  try { engineCommand(argv.slice(1)); process.exit(0); } catch (e) { console.error(`error: ${e.message}`); process.exit(1); }
}

// ── output ──
const tty = process.stdout.isTTY;
const paint = (c, s) => (tty ? `\x1b[${c}m${s}\x1b[0m` : s);
const ok = (m) => console.log(`  ${paint(32, "✔")} ${m}`);
const warn = (m) => console.log(`  ${paint(33, "!")} ${m}`);
const bad = (m) => console.log(`  ${paint(31, "✖")} ${m}`);
const head = (m) => console.log(`\n${paint(1, m)}`);

const has = (cmd) => spawnSync(isWin ? "where" : "sh", isWin ? [cmd] : ["-c", `command -v "${cmd}"`], { stdio: "ignore" }).status === 0;
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: "utf8", shell: isWin, ...opts });
const harness = (...a) => run(process.execPath, [HARNESS, ...P, ...a], { env: { ...env, STITAP_ROOT: HOME } });
const portFree = (p) => new Promise((res) => { const s = createServer(); s.once("error", () => res(false)); s.listen(p, "127.0.0.1", () => s.close(() => res(true))); });

/** Newest modification time of the .ts files under a folder (ms). */
function newest(dir, ext) {
  let t = 0;
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith(ext)) t = Math.max(t, statSync(p).mtimeMs); } };
  try { walk(dir); } catch { /* missing folder */ }
  return t;
}

/** Local model files in the usual places. */
function ggufFiles() {
  const dirs = [env.MODELS_DIR, join(homedir(), "models"), join(homedir(), "Models")].filter(Boolean);
  const out = [];
  for (const d of dirs) { try { for (const f of readdirSync(d)) if (f.toLowerCase().endsWith(".gguf") && !/mmproj/i.test(f)) out.push(join(d, f)); } catch { /* none */ } }
  return [...new Set(out)];
}

/** The configured model, and whether its server answers. */
async function configuredModel() {
  const r = harness("config", "get", "model");
  if (r.status !== 0) return { configured: false };
  const get = (k) => (r.stdout.match(new RegExp(`^${k}:\\s*"?([^"\\n]*)"?`, "m")) ?? [])[1]?.trim() ?? "";
  const provider = get("provider"), base = get("base_url"), name = get("name"), keyEnv = get("api_key_env");
  if (!name) return { configured: false };
  if (provider === "anthropic" || /api\.(openai|anthropic)\.com|openrouter|nvidia|azure/.test(base)) {
    const keySet = !!(env[keyEnv] || harness("secret", "list").stdout?.includes(keyEnv));
    return { configured: true, name, base, reachable: keySet, why: keySet ? "cloud API, key set" : `cloud API, key ${keyEnv} not set (./start.sh setup)` };
  }
  try {
    const res = await fetch(base.replace(/\/+$/, "") + "/models", { signal: AbortSignal.timeout(2500) });
    return { configured: true, name, base, reachable: res.ok || res.status === 401, why: `HTTP ${res.status}` };
  } catch (e) {
    return { configured: true, name, base, reachable: false, why: "no answer" };
  }
}

// ── checks ──
async function checks({ forStart }) {
  let failed = 0;
  head("Checking this machine");
  const [maj, min] = process.versions.node.split(".").map(Number);
  if (maj < 20 || (maj === 20 && min < 3)) { bad(`Node.js ${process.version} — 20.3 or newer is required (22 LTS recommended): https://nodejs.org`); failed++; }
  else if (maj < 22 || (maj === 22 && min < 13)) warn(`Node.js ${process.version} works; 22.13+ adds the built-in database for chat search`);
  else ok(`Node.js ${process.version}`);
  has("git") ? ok("git") : warn("git not found — the agent uses it for checkpoints and boards (https://git-scm.com)");

  // the compiled agent is committed, so a build is only needed when the sources are newer
  const built = existsSync(join(AGENT, "dist", "cli", "main.js"));
  const stale = built && newest(join(AGENT, "src"), ".ts") > newest(join(AGENT, "dist"), ".js") + 1000;
  const tsc = existsSync(join(REPO, "node_modules", "typescript", "bin", "tsc"));
  if (!built || stale) {
    if (!forStart) { (built ? warn : bad)(built ? "agent sources changed since the last build — ./start.sh rebuilds it" : "agent not built — ./start.sh builds it"); if (!built) failed++; }
    else {
      if (!tsc) {
        console.log(`  … installing the build tools (npm install)`);
        const r = run(isWin ? "npm.cmd" : "npm", ["install", "--no-audit", "--no-fund"], { cwd: REPO, stdio: "inherit" });
        if (r.status !== 0) { bad("npm install failed — see the messages above"); return failed + 1; }
      }
      console.log(`  … building the agent (npm run agent:build)`);
      const b = run(isWin ? "npm.cmd" : "npm", ["run", "-s", "agent:build"], { cwd: REPO, stdio: "inherit" });
      if (b.status !== 0) { bad("agent build failed — see the messages above"); return failed + 1; }
      ok("agent built");
    }
  } else ok("agent built and up to date");

  const v = harness("version");
  if (v.status === 0) ok(`harness ${v.stdout.trim()} runs`); else { bad(`harness does not start: ${(v.stderr || v.stdout).trim().split("\n").pop()}`); failed++; }

  try { mkdirSync(HOME, { recursive: true }); accessSync(HOME, constants.W_OK); ok(`settings folder ${HOME}`); }
  catch { bad(`cannot write ${HOME} — set STITAP_ROOT to a folder you own`); failed++; }

  head("Model");
  const m = await configuredModel();
  if (m.configured) (m.reachable ? ok : warn)(`configured: ${m.name} at ${m.base || "(provider default)"} — ${m.reachable ? "answering" : m.why}`);
  else warn("no model configured yet (./start.sh setup, or ./start.sh --model <file.gguf>)");
  if (engine === "llama") { const llama = env.LLAMA_SERVER ?? "llama-server"; has(llama) || existsSync(llama) ? ok("llama.cpp (llama-server)") : warn("llama-server not found: install llama.cpp, or leave out --engine llama"); }
  const { engineBinary } = await import("./engine.mjs");
  if (engine === "llama") { /* checked above */ }
  else if (engineBinary("rie-server")) ok("ready to run model files");
  else if (has("cargo")) ok("can run model files (the first one takes a few extra minutes, once)");
  else warn("Rust not found: needed once, only to run .gguf files on this machine (https://rustup.rs)");
  const files = ggufFiles();
  files.length ? ok(`${files.length} model file(s): ${files.slice(0, 3).map((f) => f.split(/[\\/]/).pop()).join(", ")}${files.length > 3 ? ", …" : ""}`) : warn("no .gguf files in ~/models (see https://stitap.github.io/buildbanyan/guides/#getting-started for a download)");
  const noModel = !m.reachable && !modelArg;
  if (noModel && !files.length) warn("nothing to answer the agent yet: run ./start.sh setup (Ollama, LM Studio or a cloud key) or download a model file");

  head("Ports and extras");
  (await portFree(port)) ? ok(`port ${port} free (web chat)`) : warn(`port ${port} is in use — another copy may be running (stop it, or --port <n>)`);
  has("python3") || has("python") ? ok("Python (optional: pip package, some tools)") : warn("Python not found (optional)");
  has("docker") ? ok("Docker (optional: sandboxed terminal)") : warn("Docker not found (optional: sandboxed terminal for unattended work)");
  console.log(failed ? `\n${paint(31, `${failed} required check(s) failed.`)}` : noModel ? `\n${paint(33, "Ready to run, but no model is answering yet — ./start.sh will ask which one to use.")}` : `\n${paint(32, "Ready.")}`);
  return failed;
}

/** Run a child in the foreground and exit with its code. */
function hand(cmd, args) {
  const p = spawn(cmd, args, { stdio: "inherit", env: { ...env, STITAP_ROOT: HOME, UI_PORT: String(port), ENGINE: engine } });
  for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => p.kill(s));
  p.on("exit", (code) => process.exit(code ?? 0));
}

async function ask(question, choices) {
  if (!process.stdin.isTTY) return undefined;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  console.log(`\n${question}`);
  choices.forEach((c, i) => console.log(`  ${i + 1}) ${c}`));
  const a = (await rl.question("Choose a number (Enter for 1): ")).trim() || "1";
  rl.close();
  const i = Number(a) - 1;
  return Number.isInteger(i) && i >= 0 && i < choices.length ? i : undefined;
}

// ── commands ──
if (command === "check") process.exit((await checks({ forStart: false })) ? 1 : 0);
if (["setup", "doctor", "chat", "github", "browser"].includes(command)) {
  if (command !== "github" && (await checks({ forStart: true })) && command !== "doctor") process.exit(1);
  hand(process.execPath, [HARNESS, ...P, ...(command === "chat" ? [] : [command]), ...argv.slice(1)]);
} else if (command === "start") {
  if (await checks({ forStart: true })) process.exit(1);
  const serveArgs = noOpen ? ["serve", "--port", String(port)] : ["ui", "--port", String(port)];
  if (modelArg) {
    if (!existsSync(modelArg)) { bad(`model file not found: ${modelArg}`); process.exit(1); }
    head(`Starting the local model ${modelArg.split(/[\\/]/).pop()} and the web chat`);
    hand(process.execPath, [join(AGENT, "scripts", "start-local.mjs"), modelArg, ...(noOpen ? ["--no-open"] : [])]);
  } else {
    const m = await configuredModel();
    if (m.reachable) {
      head(`Starting the web chat on ${m.name} → http://127.0.0.1:${port}  (Ctrl-C stops it)`);
      hand(process.execPath, [HARNESS, ...P, ...serveArgs]);
    } else {
      const files = ggufFiles();
      const choices = [...files.slice(0, 6).map((f) => `local model file ${f}`), "set up a model server or cloud API (Ollama, LM Studio, OpenAI, Anthropic, …)"];
      const pick = await ask(m.configured ? `The configured model (${m.name} at ${m.base}) is not answering. What should the agent use?` : "No model is set up yet. What should the agent use?", choices);
      if (pick === undefined) {
        console.log(`\nNo model to start with. Either:\n  ./start.sh --model ~/models/<file>.gguf   (local model file)\n  ./start.sh setup                          (Ollama, LM Studio, OpenAI, Anthropic, a company gateway)\nThen run ./start.sh again. Details: https://stitap.github.io/buildbanyan/guides/#getting-started`);
        process.exit(1);
      }
      if (pick < files.slice(0, 6).length) hand(process.execPath, [join(AGENT, "scripts", "start-local.mjs"), files[pick], ...(noOpen ? ["--no-open"] : [])]);
      else {
        const s = spawnSync(process.execPath, [HARNESS, ...P, "setup"], { stdio: "inherit", env: { ...env, STITAP_ROOT: HOME } });
        if (s.status !== 0) process.exit(s.status ?? 1);
        head(`Starting the web chat → http://127.0.0.1:${port}  (Ctrl-C stops it)`);
        hand(process.execPath, [HARNESS, ...P, ...serveArgs]);
      }
    }
  }
} else {
  console.error(`unknown command "${command}" — ./start.sh --help`);
  process.exit(2);
}

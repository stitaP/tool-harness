#!/usr/bin/env node
/**
 * The programs that run and train models (Rust): install, check, seal.
 *
 *   ./start.sh engine setup [--gpu] [--with-trainer]   download and build rie + rie-server (and the trainer when you have its key)
 *   ./start.sh engine status                           which binaries the harness will use
 *   ./start.sh engine run <model.gguf> "prompt"        one answer straight from the engine, no agent
 *   ./start.sh engine seal <Rust_Trainer checkout>     owner only: encrypt the committed trainer sources into engines/trainer.sealed
 *
 * Binaries go to <STITAP_ROOT>/engine/bin. Nothing is installed system-wide. Node built-ins only.
 * The trainer's sources are not public: engines/trainer.sealed is AES-256-GCM and opens only with the key in
 * STITAP_TRAINER_KEY or <STITAP_ROOT>/keys/trainer.key. The key is never part of the repository.
 */
import { spawnSync } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir, platform } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const exe = platform() === "win32" ? ".exe" : "";
export const ENGINE_REPO = "https://github.com/olapwriter-prog/Rust_Interference_engine";
export const ENGINE_COMMIT = "80728c4065e4786678989e5528f0cc6b4c988b2e";
const SEALED = join(REPO, "engines", "trainer.sealed");
const MAGIC = Buffer.from("STITAP-SEAL1");

export const stitapRoot = () => process.env.STITAP_ROOT ?? join(homedir(), ".stitap");
const engineDir = () => join(stitapRoot(), "engine");
const keyFile = () => join(stitapRoot(), "keys", "trainer.key");

/** Path of an engine binary: an explicit setting first, then what `engine setup` installed. Undefined when missing. */
export function engineBinary(name) {
  const set = { "rie-server": process.env.RIE_SERVER, rie: process.env.RIE, rust_trainer: process.env.RUST_TRAINER }[name];
  if (set) return existsSync(set) ? set : undefined;
  const p = join(engineDir(), "bin", name + exe);
  return existsSync(p) ? p : undefined;
}

// ── sealed file: MAGIC | iv (12) | tag (16) | ciphertext ──
export function seal(plain, key) {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(MAGIC);
  const body = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([MAGIC, iv, c.getAuthTag(), body]);
}
export function unseal(blob, key) {
  if (!blob.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("not a sealed file");
  let o = MAGIC.length;
  const iv = blob.subarray(o, o += 12), tag = blob.subarray(o, o += 16);
  const d = createDecipheriv("aes-256-gcm", key, iv);
  d.setAAD(MAGIC); d.setAuthTag(tag);
  try { return Buffer.concat([d.update(blob.subarray(o)), d.final()]); }
  catch { throw new Error("wrong key, or the sealed file was changed"); }
}
export function readKey() {
  const hex = (process.env.STITAP_TRAINER_KEY ?? (existsSync(keyFile()) ? readFileSync(keyFile(), "utf8") : "")).trim();
  if (!hex) return undefined;
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error("the trainer key must be 64 hexadecimal characters");
  return Buffer.from(hex, "hex");
}

const say = (m) => console.log(m);
function must(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: "inherit", ...opts });
  if (r.error || r.status !== 0) throw new Error(`${cmd} ${args[0] ?? ""} failed${r.error ? `: ${r.error.message}` : ""}`);
}
const has = (cmd) => spawnSync(cmd, ["--version"], { stdio: "ignore" }).status === 0;

/** Build in a source folder and move the binaries into place only when the build worked. */
function build(src, args, names) {
  must("cargo", ["build", "--release", "--locked", ...args], { cwd: src });
  const bin = join(engineDir(), "bin"); mkdirSync(bin, { recursive: true });
  for (const n of names) {
    const tmp = join(bin, `.${n}.new${exe}`);
    copyFileSync(join(src, "target", "release", n + exe), tmp); renameSync(tmp, join(bin, n + exe));
    say(`  ✔ ${join(bin, n + exe)}`);
  }
}

function setup(args) {
  for (const [c, how] of [["git", "https://git-scm.com"], ["cargo", "https://rustup.rs"]]) if (!has(c)) throw new Error(`${c === "cargo" ? "Rust" : c} was not found. Install it from ${how}, open a new terminal and try again.`);
  const src = join(engineDir(), "src", "inference"); mkdirSync(src, { recursive: true });
  say(`Model runner: ${ENGINE_REPO} @ ${ENGINE_COMMIT.slice(0, 7)}`);
  if (!existsSync(join(src, ".git"))) must("git", ["init", "-q"], { cwd: src });
  must("git", ["fetch", "-q", "--depth", "1", ENGINE_REPO, ENGINE_COMMIT], { cwd: src });
  must("git", ["checkout", "-q", "--detach", ENGINE_COMMIT], { cwd: src });
  build(src, ["-p", "rie-cli", "-p", "rie-server", ...(args.includes("--gpu") ? ["--features", "rie-cli/gpu,rie-server/gpu"] : [])], ["rie", "rie-server"]);

  const key = readKey();
  if (!args.includes("--with-trainer")) { say(key ? "Add --with-trainer to build the trainer too." : "Trainer: not built (it needs an access key; ask the maintainers)."); return; }
  if (!key) throw new Error(`the trainer needs its access key in ${keyFile()} or STITAP_TRAINER_KEY. Running models already works.`);
  if (!existsSync(SEALED)) throw new Error(`missing ${SEALED}`);
  say("Trainer: opening the sealed sources");
  const tar = unseal(readFileSync(SEALED), key);
  const tsrc = join(engineDir(), "src", "trainer"); mkdirSync(tsrc, { recursive: true });
  must("tar", ["-xzf", "-", "-C", tsrc], { input: tar, stdio: ["pipe", "inherit", "inherit"] });
  build(tsrc, [], ["rust_trainer"]);
}

function sealTrainer(from) {
  if (!from) throw new Error("usage: ./start.sh engine seal <path to the Rust_Trainer checkout>");
  const git = (...a) => spawnSync("git", ["-C", resolve(from), ...a], { maxBuffer: 256 << 20 });
  const tar = git("archive", "--format=tar.gz", "HEAD");
  if (tar.status !== 0) throw new Error(`git archive failed: ${tar.stderr}`);
  let key = readKey();
  if (!key) {
    key = randomBytes(32); mkdirSync(dirname(keyFile()), { recursive: true, mode: 0o700 });
    writeFileSync(keyFile(), key.toString("hex") + "\n", { mode: 0o600, flag: "wx" });
    say(`New key written to ${keyFile()}. Keep a copy in your password manager: without it the sealed file cannot be opened.`);
  }
  const blob = seal(tar.stdout, key);
  if (!unseal(blob, key).equals(tar.stdout)) throw new Error("self-check failed; nothing written");
  writeFileSync(SEALED, blob);
  say(`${SEALED}  ${(blob.length / 1024).toFixed(0)} KB, commit ${String(git("rev-parse", "--short", "HEAD").stdout).trim()}`);
}

function status() {
  for (const [n, what] of [["rie", "engine command line"], ["rie-server", "OpenAI-compatible model server"], ["rust_trainer", "LoRA trainer (restricted)"]]) {
    const p = engineBinary(n); say(`  ${p ? "✔" : "–"} ${n.padEnd(13)} ${p ?? `not installed (${what})`}`);
  }
}

export function engineCommand(args) {
  const [cmd = "status", ...rest] = args;
  if (cmd === "setup") return setup(rest);
  if (cmd === "status") return status();
  if (cmd === "seal") return sealTrainer(rest[0]);
  if (cmd === "run") {
    if (rest.length >= 2 && !engineBinary("rie")) { say("First run: preparing the harness to run model files. This takes a few minutes and happens once."); setup([]); }
    const rie = engineBinary("rie");
    if (rest.length < 2) throw new Error('usage: ./start.sh engine run <model.gguf> "prompt"');
    return must(rie, ["run", "-m", resolve(rest[0]), "--chat", "-p", rest[1], ...rest.slice(2)]);
  }
  throw new Error(`unknown engine command "${cmd}": setup | status | run | seal`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { engineCommand(process.argv.slice(2)); } catch (e) { console.error(`error: ${e.message}`); process.exit(1); }
}

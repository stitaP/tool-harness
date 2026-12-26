/**
 * Terminal execution backends: local (bash/zsh/sh or PowerShell/cmd), seatbelt (local inside the macOS sandbox), docker, ssh.
 * Every command runs non-interactively with a timeout; the working directory
 * persists across calls by reading it back after each command.
 */
import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { existsSync, createWriteStream, realpathSync, mkdirSync, statSync, symlinkSync, type WriteStream } from "node:fs";
import { platform, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { EventEmitter } from "node:events";
import { newId, shortId, sha1 } from "../util/misc.js";

export interface ExecOptions { cwd: string; timeoutMs: number; signal?: AbortSignal; onOutput?: (chunk: string) => void; env?: Record<string, string>; /** stop the command when it prints nothing and uses no CPU for this long (0/undefined = never) */ idleMs?: number }
export interface ExecResult { exitCode: number | null; output: string; cwd: string; timedOut: boolean; interrupted: boolean; truncatedBytes: number; /** stopped by the idle watchdog: no output and no CPU for idleMs */ hung?: boolean }

/** CPU seconds used so far by every process in a process group (ps TIME column), or -1 when ps cannot tell. */
export function groupCpuSeconds(pgid: number): number {
  try {
    const rows = execFileSync("ps", ["-axo", "pgid=,time="], { encoding: "utf8", maxBuffer: 16 << 20, stdio: ["ignore", "pipe", "ignore"] });
    let total = 0, seen = false;
    for (const l of rows.split("\n")) {
      const m = l.trim().match(/^(\d+)\s+(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/);
      if (!m || Number(m[1]) !== pgid) continue;
      seen = true; total += ((Number(m[2] ?? 0) * 24 + Number(m[3] ?? 0)) * 60 + Number(m[4])) * 60 + Number(m[5]);
    }
    return seen ? total : -1;
  } catch { return -1; }
}

const MARK = "__STITAP_CWD__";
const MAX_CAPTURE = 4 * 1024 * 1024;

/** The harness's environment for user commands, minus what belongs to the harness's own process:
 * NODE_TEST_CONTEXT (set when the harness runs under `node --test`) makes every `node --test` the user runs skip its files. */
export function childEnv(): NodeJS.ProcessEnv {
  const { NODE_TEST_CONTEXT: _drop, ...env } = process.env;
  const shims = toolShims(env.PATH ?? "");
  if (shims) env.PATH = `${env.PATH ?? ""}:${shims}`;   // last: a real python on PATH still wins
  return env;
}

/** First directory on PATH holding an executable named `name`, or undefined. */
export function onPath(name: string, path: string): string | undefined {
  for (const d of path.split(":")) {
    if (!d) continue;
    const p = join(d, name);
    try { if (statSync(p).isFile()) return p; } catch { /* next */ }
  }
  return undefined;
}

let shimCache: { path: string; dir: string | undefined } | undefined;
/**
 * A folder of stand-ins for the common commands macOS lacks: `python` → python3 and `pip` → pip3. Models (and the
 * checks they write) say `python …`; without this every such check fails with "command not found". The folder goes at
 * the END of PATH, so a real python is still used when there is one. Undefined when nothing is missing.
 */
export function toolShims(path: string): string | undefined {
  if (shimCache?.path === path) return shimCache.dir;
  const pairs: [string, string][] = [["python", "python3"], ["pip", "pip3"]];
  const missing = pairs.filter(([want, have]) => !onPath(want, path) && onPath(have, path));
  let dir: string | undefined;
  if (missing.length) {
    // one folder per set of targets, so different PATHs (and tests with fake tools) never share links
    dir = join(tmpdir(), `stitap-shims-${sha1(missing.map(([, have]) => onPath(have, path)).join("|")).slice(0, 10)}`);
    try {
      mkdirSync(dir, { recursive: true });
      for (const [want, have] of missing) {
        const link = join(dir, want);
        if (!existsSync(link)) symlinkSync(onPath(have, path)!, link);
      }
    } catch { dir = undefined; }
  }
  shimCache = { path, dir };
  return dir;
}

export const NONINTERACTIVE_ENV: Record<string, string> = {
  CI: "1", GIT_PAGER: "cat", PAGER: "cat", GIT_TERMINAL_PROMPT: "0", DEBIAN_FRONTEND: "noninteractive",
  PYTHONUNBUFFERED: "1", NO_COLOR: "1", TERM: "dumb", PIP_DISABLE_PIP_VERSION_CHECK: "1", npm_config_yes: "true",
};

export type ShellKind = "posix" | "powershell" | "cmd";
export interface ShellSpec { kind: ShellKind; exe: string; args: (script: string) => string[] }

function which(cmd: string): boolean {
  try {
    execFileSync(platform() === "win32" ? "where" : "which", [cmd], { stdio: "ignore" });
    return true;
  } catch { return false; }
}

export function detectShell(pref = "auto"): ShellSpec {
  const isWin = platform() === "win32";
  const pick = pref !== "auto" ? pref : isWin ? (which("pwsh") ? "pwsh" : "powershell") : process.env.SHELL && existsSync(process.env.SHELL) && /(bash|zsh)$/.test(process.env.SHELL) ? process.env.SHELL : existsSync("/bin/bash") ? "/bin/bash" : "/bin/sh";
  if (/pwsh|powershell/i.test(pick)) return { kind: "powershell", exe: pick, args: (s) => ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", s] };
  if (/(^|\\)cmd(\.exe)?$/i.test(pick)) return { kind: "cmd", exe: pick, args: (s) => ["/d", "/s", "/c", s] };
  return { kind: "posix", exe: pick, args: (s) => ["-c", s] };
}

export function wrapForCwd(cmd: string, kind: ShellKind): string {
  if (kind === "powershell") return `$ErrorActionPreference='Continue'; & { ${cmd}\n}; $__ec = if ($LASTEXITCODE -ne $null) { $LASTEXITCODE } elseif ($?) { 0 } else { 1 }; Write-Output "\`n${MARK}$((Get-Location).Path)"; exit $__ec`;
  if (kind === "cmd") return `${cmd} & echo. & echo ${MARK}%CD%`;
  return `${cmd}\n__st_ec=$?; printf '\\n${MARK}%s\\n' "$(pwd)"; exit $__st_ec`;
}

export function parseCwd(output: string, fallback: string): { output: string; cwd: string } {
  const i = output.lastIndexOf(MARK);
  if (i < 0) return { output, cwd: fallback };
  const after = output.slice(i + MARK.length);
  const line = after.split(/\r?\n/)[0].trim();
  return { output: output.slice(0, i).replace(/\r?\n$/, ""), cwd: line || fallback };
}

export function killTree(child: ChildProcess): void {
  if (!child.pid) return;
  try {
    if (platform() === "win32") execFileSync("taskkill", ["/T", "/F", "/PID", String(child.pid)], { stdio: "ignore" });
    else process.kill(-child.pid, "SIGKILL");
  } catch { try { child.kill("SIGKILL"); } catch { /* gone */ } }
}

/**
 * Foreground commands still running. The runtime kills their process groups when it shuts down: a stopped worker otherwise
 * left `node --test` runs (and the servers they started) alive for hours, owned by launchd (GridSight, 2026-11-28).
 */
const liveChildren = new Set<ChildProcess>();
export function killRunningCommands(): number { let n = 0; for (const c of liveChildren) { killTree(c); n++; } liveChildren.clear(); return n; }

function runChild(exe: string, args: string[], opts: ExecOptions & { spawnCwd?: string }, kind: ShellKind): Promise<ExecResult> {
  return new Promise((resolveP) => {
    const child = spawn(exe, args, {
      cwd: opts.spawnCwd ?? opts.cwd, env: { ...childEnv(), ...NONINTERACTIVE_ENV, ...opts.env },
      stdio: ["ignore", "pipe", "pipe"], detached: platform() !== "win32", windowsHide: true,
    });
    liveChildren.add(child); child.once("exit", () => liveChildren.delete(child));
    let out = "", dropped = 0, timedOut = false, interrupted = false, hung = false, lastOut = Date.now();
    const onData = (b: Buffer) => {
      lastOut = Date.now();
      const s = b.toString("utf8");
      if (out.length < MAX_CAPTURE) out += s; else dropped += s.length;
      opts.onOutput?.(s.includes(MARK) ? s.slice(0, s.indexOf(MARK)) : s);
    };
    child.stdout!.on("data", onData);
    child.stderr!.on("data", onData);
    // after a timeout, test runs started by the command can survive the group kill as orphans (DineFlow E2E-03 runs left
    // for 30 minutes each): sweep the command's folder for them a moment later
    const timer = setTimeout(() => { timedOut = true; killTree(child); setTimeout(() => { try { reapOrphans([opts.cwd]); } catch { /* best effort */ } }, 1500).unref(); }, opts.timeoutMs);
    // idle watchdog: a command that prints nothing and uses no CPU for idleMs is waiting on something that will not come
    // (DineFlow US0464, 2026-12-06: a tutorial recorder sat at 0% CPU with no frames for 25 min inside a 3600 s limit,
    // holding the card and its agent). A long encode or build keeps using CPU, so it is never cut short by this.
    let idleTimer: NodeJS.Timeout | undefined;
    if (opts.idleMs && opts.idleMs > 0 && opts.idleMs < opts.timeoutMs && child.pid && platform() !== "win32") {
      let cpu = -1, cpuAt = Date.now();
      const every = Math.max(1000, Math.min(30_000, Math.floor(opts.idleMs / 6)));
      idleTimer = setInterval(() => {
        const now = groupCpuSeconds(child.pid!);
        if (now < 0) return;
        if (now - cpu > 0.05) { cpu = now; cpuAt = Date.now(); return; }
        if (Date.now() - Math.max(cpuAt, lastOut) >= opts.idleMs!) {
          hung = true; clearInterval(idleTimer); killTree(child);
          setTimeout(() => { try { reapOrphans([opts.cwd]); } catch { /* best effort */ } }, 1500).unref();
        }
      }, every);
      idleTimer.unref();
    }
    const onAbort = () => { interrupted = true; killTree(child); };
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    const startedAt = Date.now();
    const done = (code: number | null) => {
      clearTimeout(timer); if (idleTimer) clearInterval(idleTimer);
      // a test run that ended normally can still leave the servers it spawned (a before() hook threw before after()
      // stopped them): DineFlow E2E test servers piled up as orphans during one long attempt (2026-11-29). Sweep the
      // folder for orphans that started during this command only, so a worker's own earlier background server is safe.
      if (!timedOut && /\b(node\s+--test|npm\s+(run\s+)?test|npx\s+(vitest|jest|playwright)|pytest|vitest|jest)\b/.test(args.join(" "))) {
        setTimeout(() => { try { reapOrphans([opts.cwd], { startedAfter: startedAt }); } catch { /* best effort */ } }, 1500).unref();
      }
      opts.signal?.removeEventListener("abort", onAbort);
      const p = parseCwd(out, opts.cwd);
      void kind;
      resolveP({ exitCode: code, output: p.output, cwd: p.cwd, timedOut, interrupted, truncatedBytes: dropped, ...(hung ? { hung: true } : {}) });
    };
    child.on("error", (e) => { out += `\n[spawn error] ${e.message}`; done(127); });
    child.on("close", (code) => done(code));
  });
}

export interface BackgroundHandle { pid?: number; child: ChildProcess }

export interface TerminalBackend {
  readonly name: string;
  readonly shell: ShellSpec;
  exec(cmd: string, opts: ExecOptions): Promise<ExecResult>;
  spawnBackground(cmd: string, cwd: string): BackgroundHandle;
  describe(): string;
}

export class LocalBackend implements TerminalBackend {
  readonly name = "local";
  readonly shell: ShellSpec;
  constructor(shellPref = "auto") { this.shell = detectShell(shellPref); }
  exec(cmd: string, opts: ExecOptions) {
    const cwd = existsSync(opts.cwd) ? opts.cwd : process.cwd();
    return runChild(this.shell.exe, this.shell.args(wrapForCwd(cmd, this.shell.kind)), { ...opts, cwd }, this.shell.kind);
  }
  spawnBackground(cmd: string, cwd: string): BackgroundHandle {
    const child = spawn(this.shell.exe, this.shell.args(cmd), { cwd, env: { ...childEnv(), ...NONINTERACTIVE_ENV }, stdio: ["pipe", "pipe", "pipe"], detached: platform() !== "win32", windowsHide: true });
    return { pid: child.pid, child };
  }
  describe() { return `local (${this.shell.kind}: ${this.shell.exe})`; }
}

/** macOS Seatbelt profile for SeatbeltBackend: reads allowed except the blocked folders, writes only under `writable`,
 * network only to this machine unless `network` is true. Paths are resolved (symlinks too: /tmp is /private/tmp). */
export function seatbeltProfile(writable: string[], blocked: string[], network: boolean): string {
  const real = (p: string) => { try { return realpathSync(p); } catch { return resolve(p); } };
  const q = (p: string) => JSON.stringify(real(p));
  const home = process.env.HOME || "";
  const exp = (p: string) => (p.startsWith("~/") ? join(home, p.slice(2)) : p);
  const w = [...new Set([...writable, tmpdir(), "/tmp", "/private/var/folders"].filter(Boolean).map(exp))];
  return [
    "(version 1)",
    "(allow default)",
    "(deny file-write*)",
    `(allow file-write* ${w.map((p) => `(subpath ${q(p)})`).join(" ")} (literal "/dev/null") (literal "/dev/zero") (literal "/dev/tty") (regex #"^/dev/fd/") (literal "/dev/stdout") (literal "/dev/stderr"))`,
    ...(blocked.length ? [`(deny file-read* file-write* ${blocked.map((p) => `(subpath ${q(exp(p))})`).join(" ")})`] : []),
    ...(network ? [] : ["(deny network-outbound)", '(allow network-outbound (remote ip "localhost:*"))', "(allow network-outbound (remote unix-socket))"]),
  ].join("\n");
}

/** The local shell inside macOS's sandbox (`sandbox-exec`, Seatbelt): no Docker needed. Commands may write only in the
 * working folder (the harness's start folder plus `terminal.sandbox_write`) and temp folders, cannot read the blocked paths,
 * and reach only this machine unless `terminal.sandbox_network` is true. Web search and the browser tools run in the
 * harness itself, not in the terminal, so research still works. */
export class SeatbeltBackend implements TerminalBackend {
  readonly name = "seatbelt";
  readonly shell: ShellSpec;
  private profile: string;
  constructor(shellPref: string, private writable: string[], blocked: string[], private network: boolean) {
    if (platform() !== "darwin" || !existsSync("/usr/bin/sandbox-exec")) throw new Error("terminal.backend seatbelt needs macOS (/usr/bin/sandbox-exec)");
    this.shell = detectShell(shellPref);
    if (this.shell.kind !== "posix") this.shell = detectShell("/bin/zsh");
    this.profile = seatbeltProfile(writable, blocked, network);
  }
  exec(cmd: string, opts: ExecOptions) {
    const cwd = existsSync(opts.cwd) ? opts.cwd : process.cwd();
    return runChild("/usr/bin/sandbox-exec", ["-p", this.profile, this.shell.exe, ...this.shell.args(wrapForCwd(cmd, "posix"))], { ...opts, cwd }, "posix");
  }
  spawnBackground(cmd: string, cwd: string): BackgroundHandle {
    const child = spawn("/usr/bin/sandbox-exec", ["-p", this.profile, this.shell.exe, ...this.shell.args(cmd)], { cwd, env: { ...childEnv(), ...NONINTERACTIVE_ENV }, stdio: ["pipe", "pipe", "pipe"], detached: true });
    return { pid: child.pid, child };
  }
  describe() { return `seatbelt (macOS sandbox; writes: ${this.writable.join(", ")} + temp; network: ${this.network ? "on" : "this machine only"})`; }
}

export class DockerBackend implements TerminalBackend {
  readonly name = "docker";
  readonly shell: ShellSpec = { kind: "posix", exe: "sh", args: (s) => ["-c", s] };
  private container: string;
  private started = false;
  constructor(private image: string, private mountDir: string) {
    this.container = `stitap-${sha1(resolve(mountDir) + image).slice(0, 10)}`;
  }
  private ensure() {
    if (this.started) return;
    try {
      const st = execFileSync("docker", ["inspect", "-f", "{{.State.Running}}", this.container], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
      if (st !== "true") execFileSync("docker", ["start", this.container], { stdio: "ignore" });
    } catch {
      const mount = resolve(this.mountDir);
      const target = platform() === "win32" ? "/workspace" : mount;
      execFileSync("docker", ["run", "-d", "--name", this.container, "-v", `${mount}:${target}`, "-w", target, "--init", this.image, "sleep", "infinity"], { stdio: "ignore" });
    }
    this.started = true;
  }
  private mapCwd(cwd: string) { return platform() === "win32" ? "/workspace" : cwd; }
  exec(cmd: string, opts: ExecOptions) {
    this.ensure();
    const inner = `cd ${JSON.stringify(this.mapCwd(opts.cwd))} 2>/dev/null; ${wrapForCwd(cmd, "posix")}`;
    return runChild("docker", ["exec", "-i", this.container, "sh", "-c", inner], { ...opts, idleMs: 0, spawnCwd: process.cwd() }, "posix");   // the work runs remotely: the local client always looks idle
  }
  spawnBackground(cmd: string, cwd: string): BackgroundHandle {
    this.ensure();
    const child = spawn("docker", ["exec", "-i", this.container, "sh", "-c", `cd ${JSON.stringify(this.mapCwd(cwd))}; ${cmd}`], { stdio: ["pipe", "pipe", "pipe"] });
    return { pid: child.pid, child };
  }
  describe() { return `docker (${this.image}, container ${this.container})`; }
}

export class SshBackend implements TerminalBackend {
  readonly name = "ssh";
  readonly shell: ShellSpec = { kind: "posix", exe: "bash", args: (s) => ["-c", s] };
  constructor(private host: string) {}
  exec(cmd: string, opts: ExecOptions) {
    const inner = `cd ${JSON.stringify(opts.cwd)} 2>/dev/null; ${wrapForCwd(cmd, "posix")}`;
    return runChild("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=15", this.host, "bash", "-lc", JSON.stringify(inner)], { ...opts, idleMs: 0, spawnCwd: process.cwd() }, "posix");   // the work runs remotely: the local client always looks idle
  }
  spawnBackground(cmd: string, cwd: string): BackgroundHandle {
    const child = spawn("ssh", ["-o", "BatchMode=yes", this.host, "bash", "-lc", JSON.stringify(`cd ${JSON.stringify(cwd)}; ${cmd}`)], { stdio: ["pipe", "pipe", "pipe"] });
    return { pid: child.pid, child };
  }
  describe() { return `ssh (${this.host})`; }
}

// ─── background process registry ────────────────────────────────────────────

export interface BgProcess {
  id: string; command: string; cwd: string; sessionId: string; pid?: number; startedAt: number;
  status: "running" | "exited" | "killed"; exitCode: number | null; endedAt?: number;
  notifyOnExit: boolean; logFile: string;
}

export class ProcessRegistry extends EventEmitter {
  private procs = new Map<string, BgProcess & { buf: string; read: number; child: ChildProcess; log: WriteStream }>();
  constructor(private logDir: string) { super(); }

  start(backend: TerminalBackend, command: string, cwd: string, sessionId: string, notifyOnExit = true): BgProcess {
    const id = shortId("p_");
    const h = backend.spawnBackground(command, cwd);
    const logFile = join(this.logDir, `${id}.log`);
    const log = createWriteStream(logFile);
    const rec = { id, command, cwd, sessionId, pid: h.pid, startedAt: Date.now(), status: "running" as const, exitCode: null, notifyOnExit, logFile, buf: "", read: 0, child: h.child, log };
    this.procs.set(id, rec as any);
    const onData = (b: Buffer) => {
      const s = b.toString("utf8");
      log.write(s);
      rec.buf += s;
      if (rec.buf.length > 256 * 1024) { const cut = rec.buf.length - 200 * 1024; rec.buf = rec.buf.slice(cut); rec.read = Math.max(0, rec.read - cut); }
    };
    h.child.stdout?.on("data", onData);
    h.child.stderr?.on("data", onData);
    h.child.on("error", (e) => onData(Buffer.from(`\n[spawn error] ${e.message}\n`)));
    h.child.on("close", (code) => {
      const r = this.procs.get(id) as any;
      if (r.status === "running") r.status = "exited";
      r.exitCode = code; r.endedAt = Date.now();
      log.end();
      this.emit("exit", this.public(r));
    });
    return this.public(rec);
  }

  private public(r: any): BgProcess {
    const { buf: _b, read: _r, child: _c, log: _l, ...p } = r;
    return p;
  }

  list(sessionId?: string): BgProcess[] { return [...this.procs.values()].filter((p) => !sessionId || p.sessionId === sessionId).map((p) => this.public(p)); }
  get(id: string) { const p = this.procs.get(id); return p ? this.public(p) : null; }

  poll(id: string): { proc: BgProcess; newOutput: string } | null {
    const p = this.procs.get(id);
    if (!p) return null;
    const out = p.buf.slice(p.read);
    p.read = p.buf.length;
    return { proc: this.public(p), newOutput: out };
  }

  tail(id: string, chars = 4000): string | null { const p = this.procs.get(id); return p ? p.buf.slice(-chars) : null; }

  write(id: string, data: string): boolean {
    const p = this.procs.get(id);
    if (!p || p.status !== "running" || !p.child.stdin) return false;
    p.child.stdin.write(data);
    return true;
  }

  async wait(id: string, timeoutMs: number, signal?: AbortSignal): Promise<BgProcess | null> {
    const p = this.procs.get(id);
    if (!p) return null;
    if (p.status !== "running") return this.public(p);
    await new Promise<void>((res) => {
      const t = setTimeout(res, timeoutMs);
      const onExit = (x: BgProcess) => { if (x.id === id) { clearTimeout(t); this.off("exit", onExit); res(); } };
      this.on("exit", onExit);
      signal?.addEventListener("abort", () => { clearTimeout(t); res(); }, { once: true });
    });
    return this.public(this.procs.get(id));
  }

  /** Stop gracefully: SIGINT to the process group (lets recorders/servers flush), SIGKILL after graceMs if still alive. */
  kill(id: string, graceMs = 3000): boolean {
    const p = this.procs.get(id);
    if (!p || p.status !== "running") return false;
    p.status = "killed";
    const pid = p.child.pid;
    if (!pid || platform() === "win32" || graceMs <= 0) { killTree(p.child); return true; }
    try { process.kill(-pid, "SIGINT"); } catch { try { p.child.kill("SIGINT"); } catch { /* gone */ } }
    const t = setTimeout(() => { if (p.child.exitCode === null && p.child.signalCode === null) killTree(p.child); }, graceMs);
    t.unref?.();
    return true;
  }

  killAll(): void { for (const p of this.procs.values()) if (p.status === "running") killTree(p.child); }
  /** Stop the background processes one session started (a card attempt that ended); returns how many. */
  killSession(sessionId: string): number { let n = 0; for (const p of this.procs.values()) if (p.sessionId === sessionId && p.status === "running") { killTree(p.child); n++; } return n; }
}


/**
 * Stop orphaned processes (parent gone, owned by init/launchd) whose working folder is inside one of `dirs`: test runs and
 * servers a worker left behind ran for hours in a GridSight worktree (2026-11-29), holding ports and memory. Only orphans
 * inside the given folders are touched; returns the pids stopped.
 */
export function reapOrphans(dirs: string[], opts: { startedAfter?: number } = {}): number[] {
  // a killed orphan's own children become orphans in turn: repeat until a pass finds none
  const all: number[] = [];
  for (let pass = 0; pass < 4; pass++) { const got = reapOnce(dirs, opts.startedAfter); if (!got.length) break; all.push(...got); }
  return all;
}

/** ps etime ([[dd-]hh:]mm:ss) in ms. */
export function etimeMs(t: string): number {
  const m = t.trim().match(/^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/);
  if (!m) return Infinity;
  return ((Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0)) * 3600 + Number(m[3]) * 60 + Number(m[4])) * 1000;
}

function reapOnce(dirs: string[], startedAfter?: number): number[] {
  if (platform() === "win32" || !dirs.length) return [];
  // never this process, its process group or its ancestors: a board loop started with nohup is itself an orphan in the
  // project folder, and reaping its group stopped the DineFlow board (2026-11-29 05:07)
  // real paths: lsof reports /private/var/… for /var/…, /private/tmp for /tmp on macOS
  const real = (d: string) => { try { return realpathSync(d); } catch { return resolve(d); } };
  const roots = dirs.flatMap((d) => [resolve(d), real(d)]).map((d) => d.replace(/\/+$/, "") + "/");
  let rows = "";
  try { rows = execFileSync("ps", ["-axo", "pid=,ppid=,pgid=,etime=,command="], { encoding: "utf8", maxBuffer: 16 << 20, stdio: ["ignore", "pipe", "ignore"] }); } catch { return []; }
  const now = Date.now();
  const procs = rows.split("\n").map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/)).filter(Boolean).map((m) => ({ pid: Number(m![1]), ppid: Number(m![2]), pgid: Number(m![3]), started: now - etimeMs(m![4]), cmd: m![5] }));
  const byPid = new Map(procs.map((p) => [p.pid, p]));
  const mine = byPid.get(process.pid);
  const protectedPids = new Set<number>([process.pid]);
  for (let p = mine; p && p.pid > 1; p = byPid.get(p.ppid)) protectedPids.add(p.pid);
  const out: number[] = [];
  for (const pr of procs) {
    const { pid, ppid, pgid, cmd, started } = pr;
    if (ppid !== 1 || protectedPids.has(pid) || (mine && pgid === mine.pgid)) continue;
    // a sweep after one command only touches what started during that command (ps etime has 1 s resolution)
    if (startedAfter !== undefined && !(started >= startedAfter - 2000)) continue;
    // only leftover programs (test runners, servers, package scripts), never shells, supervisors or the harness itself
    // a shell counts only when it just wraps a test or package run (`zsh -c node --test …`, left by a timed-out command)
    const program = /^\S*(node|python3?|deno|bun|npm|npx)\b/.test(cmd);
    // also a shell that wraps any program run (`zsh -c VERTICAL=1 node media/tutorials/run.mjs …`): its child still has a
    // parent, so it never looked orphaned — three DineFlow tutorial recorders ran for 10 hours that way (2026-12-06)
    const wrappedTest = /^\S*\b(z|ba)?sh\s+-c\s+.*\b(node|python3?|deno|bun|npm|npx|pytest|vitest|jest)\b/.test(cmd);
    if (!(program || wrappedTest) || /harness\.mjs|run-board|run-swarm|kanban|caffeinate/.test(cmd)) continue;
    let cwd = "";
    try { cwd = execFileSync("lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"], { encoding: "utf8" }).split("\n").find((l) => l.startsWith("n"))?.slice(1) ?? ""; } catch { continue; }
    if (!roots.some((r) => (cwd + "/").startsWith(r))) continue;
    // its own group only when it leads one (a test run and its children); otherwise just the process
    try { if (pgid === pid) process.kill(-pid, "SIGKILL"); else process.kill(pid, "SIGKILL"); } catch { continue; }
    out.push(pid);
  }
  return out;
}

import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dangerReason, isMutating } from "../safety/dangerous.js";
import { resolvePath, commandIntoWorktree } from "../safety/paths.js";
import { obj, str, int, bool, enm } from "./types.js";
import { reapOrphans } from "./backends.js";
export const terminalTool = {
    name: "terminal",
    toolset: "terminal",
    tier: "slm",
    description: "Run a shell command on the user's machine (non-interactive). The working directory persists between calls (use `cd`). " +
        "Use for running programs, tests, git, package managers, builds. Set background=true for servers or long jobs, then use process_manage. " +
        "Never use interactive commands (vim, less, top); pass -y/--yes flags. Prefer read_file/patch over cat/sed for file edits.",
    parameters: obj({
        command: str("The command to run"),
        timeout: int("Timeout in seconds (default from config, max 3600)"),
        background: bool("Run in the background and return a process id immediately"),
        workdir: str("Directory to run in (defaults to the session's current directory)"),
    }, ["command"]),
    async handler(a, ctx) {
        const command = commandIntoWorktree(ctx.cwd, String(a.command ?? "").trim());
        if (!command)
            return "error: empty command";
        const rt = ctx.rt;
        const cwd = a.workdir ? resolvePath(ctx.cwd, a.workdir) : ctx.cwd;
        const wide = wideKill(command, cwd) ?? protectedKill(command);
        if (wide)
            return wide;
        const why = dangerReason(command);
        if (why) {
            const ok = await ctx.requestApproval({ tool: "terminal", command, reason: why });
            if (!ok)
                return `BLOCKED: this command was not approved (${why}). Do not retry it; choose a safer approach or ask the user.`;
        }
        if (isMutating(command))
            rt.checkpoints.take(cwd, `before: ${command.slice(0, 120)}`);
        // a test run gets the same time limit as the board's own check (kanban.test_timeout_s): a test that leaves a browser
        // or server open never exits, and five such runs of one DineFlow card hung for up to an hour each (2026-12-05)
        const testCap = TEST_RUN.test(command) ? Math.max(30, Number(rt.cfg.data.kanban?.test_timeout_s) || 600) : 0;
        if (a.background) {
            const p = rt.processes.start(rt.terminal, command, cwd, ctx.session.id, true);
            if (testCap)
                setTimeout(() => { if (rt.processes.get(p.id)?.status === "running")
                    rt.processes.kill(p.id); }, testCap * 1000).unref();
            return `Started background process ${p.id} (pid ${p.pid ?? "?"}). Use process_manage with action=poll/log/wait/kill and id=${p.id}. You'll be notified when it exits.` +
                (testCap ? ` It is a test run, so it is stopped after ${testCap} s if it has not exited.` : "");
        }
        const timeoutS = Math.min(Number(a.timeout) || rt.cfg.data.terminal.timeout, 3600, testCap || 3600);
        // a test run starts clean: servers an earlier command left orphaned in the folder would hold the ports it needs
        if (testCap) {
            try {
                reapOrphans([cwd]);
            }
            catch { /* best effort */ }
        }
        let lastFlush = 0, pending = "";
        const res = await rt.terminal.exec(command, {
            cwd, timeoutMs: timeoutS * 1000, signal: ctx.signal,
            idleMs: Number(rt.cfg.data.terminal.idle_timeout ?? 300) * 1000,
            onOutput: (chunk) => {
                pending += chunk;
                const now = Date.now();
                if (now - lastFlush > 120) {
                    ctx.progress(pending);
                    pending = "";
                    lastFlush = now;
                }
            },
        });
        if (pending)
            ctx.progress(pending);
        if (res.cwd && res.cwd !== ctx.cwd && existsSync(res.cwd))
            ctx.setCwd(res.cwd);
        const idleS = Number(rt.cfg.data.terminal.idle_timeout ?? 300);
        const head = res.interrupted ? "[interrupted by user]" : res.hung ? `[stopped: HUNG — no output and no CPU for ${idleS} s, so it was waiting for something that never came (a page or selector that never appears, a server that is not running, a network request with no timeout, a prompt). Running it again will hang the same way. Find what it waits on: add a timeout to that wait and print a line before each step so the stuck step shows; check that any server it needs is up first]` : res.timedOut ? (/\b(--test|pytest|jest|vitest|mocha|npm (run )?test|go test|cargo test)\b/.test(command) ? `[timed out after ${timeoutS}s — a test never finished: something keeps it waiting (open server, socket, stream, SSE connection, timer, or a promise that never resolves). Do not run it in the background; find the stuck test and fix it]` : `[timed out after ${timeoutS}s and was stopped. Long jobs (recording a video, encoding with ffmpeg, a build, a download) are normal and allowed: run the same command again with background=true, then process_manage action=wait id=<id> timeout=600 (repeat until it exits) and process_manage action=log to read its output. Do not replace the job's output file with a placeholder.]`) : `exit code: ${res.exitCode}`;
        const body = res.output.trim() || "(no output)";
        return `${head}\n${body}${res.truncatedBytes ? `\n[${res.truncatedBytes} more bytes not captured]` : ""}${res.cwd !== cwd ? `\n[cwd is now ${res.cwd}]` : ""}`;
    },
};
export const processTool = {
    name: "process_manage",
    toolset: "terminal",
    tier: "standard",
    description: "Manage background processes started with terminal(background=true): list, poll (new output), log (tail), wait (until exit or timeout), kill, write (send stdin).",
    parameters: obj({
        action: enm(["list", "poll", "log", "wait", "kill", "write"], "What to do"),
        id: str("Process id (all actions except list)"),
        input: str("Text to send to stdin (write); include \\n for Enter"),
        timeout: int("Seconds to wait (wait; default 60)"),
    }, ["action"]),
    async handler(a, ctx) {
        const P = ctx.rt.processes;
        const fmt = (p) => `${p.id} [${p.status}${p.exitCode !== null ? ` exit ${p.exitCode}` : ""}] ${p.command.slice(0, 100)} (started ${new Date(p.startedAt).toLocaleTimeString()})`;
        switch (a.action) {
            case "list": {
                const l = P.list(ctx.session.id);
                return l.length ? l.map(fmt).join("\n") : "No background processes.";
            }
            case "poll": {
                const r = P.poll(a.id);
                return r ? `${fmt(r.proc)}\n--- new output ---\n${r.newOutput || "(none)"}` : `unknown process ${a.id}`;
            }
            case "log": {
                const t = P.tail(a.id, 8000);
                const p = P.get(a.id);
                return p ? `${fmt(p)}\n--- last output ---\n${t || "(empty)"}\nFull log: ${p.logFile}` : `unknown process ${a.id}`;
            }
            case "wait": {
                const p = await P.wait(a.id, (Number(a.timeout) || 60) * 1000, ctx.signal);
                return p ? `${fmt(p)}\n--- last output ---\n${P.tail(a.id, 4000) || "(empty)"}` : `unknown process ${a.id}`;
            }
            case "kill": return P.kill(a.id) ? `stopped ${a.id} (interrupted; force-killed after 3 s if it does not exit)` : `process ${a.id} is not running`;
            case "write": return P.write(a.id, String(a.input ?? "")) ? "sent" : `process ${a.id} is not running`;
            default: return `unknown action ${a.action}`;
        }
    },
};
/**
 * A process kill by name or pattern (pkill -f, killall, kill $(pgrep -f …)) that does not name the project's own folder
 * reaches every matching process on the machine: a DineFlow worker's `pkill -f "apps/console/server.mjs"` also stopped
 * another project's consoles (2026-11-28). Refused with the safe ways to do it; returns null when the command is fine.
 */
export function wideKill(command, cwd) {
    const parts = command.split(/&&|\|\||;|\n/);
    for (const part of parts) {
        const m = part.match(/\b(pkill|killall)\b([^|]*)/) ?? part.match(/\bkill\b[^$]*\$\(\s*pgrep\b([^)]*)\)/);
        if (!m)
            continue;
        const args = (m[2] ?? m[1] ?? "").replace(/(^|\s)-\w+(\s+\d+)?/g, " ").trim();
        const pattern = args.replace(/^['"]|['"]$/g, "").trim();
        if (!pattern)
            continue;
        const home = cwd.replace(/\/+$/, "");
        if (pattern.includes(home) || (pattern.startsWith("/") && pattern.startsWith(home)))
            continue;
        return `BLOCKED: \`${part.trim()}\` would stop every process on this machine whose command matches "${pattern}", including other projects' servers. Stop only your own: use the process id you started (process_manage action=kill, or kill <pid>), or put this project's absolute path in the pattern, e.g. pkill -f "${home}/${pattern.replace(/^\.?\//, "")}".`;
    }
    return null;
}
/**
 * `kill <pid>` of a process the agent does not own. A portalforge worker ran `pgrep -a node`, then `kill -9` on every pid it
 * listed, the swarm build that ran it among them (2026-12-09 02:15Z): five cards were left "running" with no worker for
 * hours, and another project's swarm died too. Refused: this harness process and its parents, any other harness process,
 * and the Claude app. Returns null when the command is fine (no literal pids, or only the agent's own servers).
 */
export function protectedKill(command, info = psInfo) {
    const pids = new Set();
    for (const part of command.split(/&&|\|\||;|\n|\|/)) {
        const m = part.match(/(?:^|\s)kill\s+((?:-\S+\s+)*)([\d\s]+)/);
        if (!m)
            continue;
        for (const t of m[2].trim().split(/\s+/)) {
            const n = Number(t);
            if (Number.isInteger(n) && n > 1)
                pids.add(n);
        }
    }
    // pgrep … | xargs kill: every matching process on the machine, like pkill
    if (/\bpgrep\b[^|]*\|\s*xargs\s+(?:-\S+\s+)*kill\b/.test(command))
        return "BLOCKED: `pgrep … | xargs kill` stops every matching process on this machine, the harness that runs you included. Stop only the process ids you started yourself (process_manage action=kill, or kill <pid> of your own server; lsof -ti:<your port> | xargs kill is fine).";
    if (!pids.size)
        return null;
    const mine = new Set();
    try {
        let p = process.pid;
        for (let i = 0; i < 20 && p > 1; i++) {
            mine.add(p);
            const r = info([p])[0];
            if (!r)
                break;
            p = r.ppid;
        }
    }
    catch { /* ps unavailable */ }
    let rows = [];
    try {
        rows = info([...pids]);
    }
    catch {
        return null;
    }
    const bad = rows.filter((r) => mine.has(r.pid) || /harness\.mjs|stitap|Claude\.app|claude-code|caffeinate/.test(r.cmd));
    if (!bad.length)
        return null;
    return `BLOCKED: ${bad.map((r) => `${r.pid} (${r.cmd.slice(0, 80)})`).join(", ")} ${bad.length > 1 ? "are" : "is"} not yours: ${bad.some((r) => mine.has(r.pid)) ? "it runs you, and killing it stops this card and every other agent's" : "it is another agent's harness or the user's app"}. Kill only processes you started (process_manage action=kill, or the pid of your own server, found with lsof -ti:<your port>). Do not kill processes found with pgrep/ps.`;
}
function psInfo(pids) {
    const out = execFileSync("ps", ["-o", "pid=,ppid=,command=", "-p", pids.join(",")], { encoding: "utf8", timeout: 3000 }).trim();
    return out ? out.split("\n").map((l) => { const m = l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/); return m ? { pid: +m[1], ppid: +m[2], cmd: m[3] } : null; }).filter((x) => !!x) : [];
}
/** Commands that run a test suite (also inside `cd … && …` and pipes). */
export const TEST_RUN = /\b(node\s+--test|npm\s+(run\s+)?test|npx\s+(vitest|jest|playwright\s+test)|pytest|vitest|jest|mocha|go\s+test|cargo\s+test)\b/;

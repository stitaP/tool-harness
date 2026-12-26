/**
 * Kanban board: a small Jira-style tracker. Main features (epics) are MF001, MF002 …; every story or bug sits under one
 * and is numbered after it (MF006 → US0061, BG0061). Cards have types (epic/task/bug), acceptance criteria,
 * a test command that gates "done", threaded comments, a status history and linked git commits. Cards are dispatched
 * to worker sessions in goal mode; interrupted cards (power cut, crash) are put back on the queue by recover().
 */
import { knownContextLimit } from "../providers/context-limit.js";
import { notebookBlock, notesRel } from "../util/cardnotes.js";
import { isLocal } from "./hybrid.js";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { buildPage, wikiBlock, readPage } from "./wiki.js";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, chmodSync } from "node:fs";
import { hollowCheck, namePattern, stubRoutes, testFilesMatching } from "./hollow.js";
import { missingImages } from "./images.js";
import { toolShims, reapOrphans } from "../tools/backends.js";
import { cardWords, factsBlock, projectShape } from "./facts.js";
import { capWords, duplicateExports, exampleCaps, exampleRoots, globalIndexPath, harvestCard, loadIndex, matchCapabilities, packCaps, projectIndexPath, projectModuleCaps, readyToolsBlock, saveIndex, storeCaps } from "./capabilities.js";
import { memoryBlock, readVault, remember, vaultLeaks } from "./memory.js";
import { compileErrors } from "../tools/afteredit.js";
import { cardDoctor, commandExists, expandNpmCheck, failureLine, failureSignature, outsidePathHint, progressSignature } from "./doctor.js";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { shortId, errMsg } from "../util/misc.js";
import { log } from "../util/log.js";
import { obj, str, enm, arr, int, bool } from "../tools/types.js";
import { importPlan } from "./plan.js";
import { expandHome } from "../safety/paths.js";
import { verifyCard, writeVerifyTest, checkBuilt, stubFiles, cardFileExists } from "./verify.js";
import { cardPages, formatScreenProblems, screenProblems } from "./screens.js";
import { Boards } from "./boards.js";
import { Projects } from "./projects.js";
import { enrichBoard, describeEnrich } from "./enrich.js";
import { startDesignJob, designJob, stopDesignJob, describeJob, runningDesignJob, DESIGN_WAIT } from "./design.js";
import { createWorktree, mergeWorktree, removeWorktree, worktreeChanges } from "../runtime/worktree.js";
import { kindOf } from "./swarm.js";
const HOOK_MARK = "# stitap-kanban-hook";
const HOOK = `#!/bin/sh
${HOOK_MARK}
# While a kanban card is active, every commit message must start with the card key.
f="$(git rev-parse --git-dir)/stitap-card"
[ -f "$f" ] || exit 0
key=$(cat "$f")
head -n 1 "$1" | grep -qE "^$key([^A-Za-z0-9]|$)" && exit 0
# hybrid mode: a card assigned to an external worker (kanban assign KEY claude) may commit under its own key meanwhile
ext="$(git rev-parse --git-dir)/stitap-external"
k2=$(head -n 1 "$1" | grep -oE '^[A-Z]+[0-9]+')
[ -n "$k2" ] && [ -f "$ext" ] && grep -qxF "$k2" "$ext" && exit 0
echo "stitaP: commit message must start with the active card key $key" >&2; exit 1
`;
/**
 * PATH for a card's check: the project's own tools first, like `npm run` does — node_modules/.bin of the folder and
 * of each folder above it — so a check can call markdownlint, tsc, eslint … that the card installed with npm.
 */
export function checkPath(cwd, path = process.env.PATH ?? "") {
    const bins = [];
    for (let d = resolve(cwd);; d = dirname(d)) {
        const b = join(d, "node_modules", ".bin");
        if (existsSync(b))
            bins.push(b);
        if (dirname(d) === d)
            break;
    }
    const shims = toolShims(path); // python → python3 where macOS has no python
    return [...bins, path, ...(shims ? [shims] : [])].filter(Boolean).join(":");
}
/**
 * Paths a check command needs that do not exist yet: the test folders/files of pytest, jest, vitest, mocha, node --test,
 * and the script of python/node/sh x. A card that writes its own tests must create them THERE; models put tests in their
 * usual tests/ folder instead and the check keeps saying "file or directory not found".
 */
export function missingCheckPaths(cwd, testCmd) {
    const out = [];
    for (const part of testCmd.split(/&&|\|\||;|\|/)) {
        const w = part.trim().split(/\s+/).filter(Boolean);
        let i = 0;
        while (i < w.length && /^(npx|python3?|-m|--no-install)$/.test(w[i]) && !(w[i].startsWith("python") && w[i + 1] && !w[i + 1].startsWith("-") && w[i + 1] !== "-m"))
            i++;
        const tool = w[i];
        if (!tool)
            continue;
        let args = [];
        if (/^(pytest|jest|vitest|mocha)$/.test(tool) || (tool === "node" && w[i + 1] === "--test")) {
            const rest = w.slice(tool === "node" ? i + 2 : i + 1);
            for (let j = 0; j < rest.length; j++) {
                if (/^(-k|-m|-c|-p|--rootdir|--config|-t)$/.test(rest[j])) {
                    j++;
                    continue;
                }
                if (!rest[j].startsWith("-") && rest[j] !== "run")
                    args.push(rest[j]);
            }
        }
        else if (/^(python3?|node|sh|bash)$/.test(tool)) {
            const a = w.slice(i + 1).find((x) => !x.startsWith("-"));
            if (a && /\.(py|m?js|cjs|ts|sh)$/.test(a))
                args = [a];
        }
        for (const a of args)
            if (!existsSync(resolve(cwd, a.split("::")[0])))
                out.push(a.split("::")[0]);
    }
    return [...new Set(out)];
}
/**
 * Project files reachable through relative imports from `files` (JS/TS `from "./x.ts"` / `import("../y")`, Python
 * `from .x import` stays out), so committing a card's files also commits the helpers they need. Folders are expanded to
 * their code files. Only paths inside cwd; at most 200 files.
 */
export function importClosure(cwd, files) {
    const root = resolve(cwd);
    const seen = new Set();
    const queue = [];
    const pushFile = (rel) => { if (!seen.has(rel)) {
        seen.add(rel);
        queue.push(rel);
    } };
    for (const f of files) {
        const abs = resolve(root, f);
        try {
            if (statSync(abs).isDirectory()) {
                for (const e of readdirSync(abs))
                    if (/\.(m?[jt]sx?|cjs)$/.test(e))
                        pushFile(relative(root, join(abs, e)));
            }
            else
                pushFile(relative(root, abs));
        }
        catch { /* missing */ }
    }
    while (queue.length && seen.size < 200) {
        const rel = queue.shift();
        if (!/\.(m?[jt]sx?|cjs)$/.test(rel))
            continue;
        let src = "";
        try {
            src = readFileSync(join(root, rel), "utf8");
        }
        catch {
            continue;
        }
        for (const m of src.matchAll(/(?:from\s+|import\s*\(\s*|require\s*\(\s*)["'](\.{1,2}\/[^"']+)["']/g)) {
            const base = resolve(root, dirname(rel), m[1]);
            for (const cand of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.mjs`, join(base, "index.ts"), join(base, "index.js")]) {
                if (!cand.startsWith(root + "/"))
                    break;
                try {
                    if (statSync(cand).isFile()) {
                        pushFile(relative(root, cand));
                        break;
                    }
                }
                catch { /* next */ }
            }
        }
    }
    return [...seen];
}
/** The folders and files a check command runs, existing or not (pytest legal → legal; python scripts/x.py → scripts/x.py). */
/**
 * The code a card removed from its files (deleted lines of `git diff <before its first commit>..HEAD`), for a restore card:
 * with a small context window the model had no room to dig it out with git show before it was pushed to write
 * (DineFlow US0456 was blocked twice asking to read). Capped; empty when there is no history.
 */
export function removedCode(cwd, key, files, max = 7000, focus = []) {
    try {
        const g = (...a) => execFileSync("git", a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 16 << 20 }).trim();
        const first = g("log", "--format=%H", `--grep=${key}`, "--reverse").split("\n")[0];
        if (!first)
            return "";
        const diff = g("diff", "--unified=0", `${first}^`, "HEAD", "--", ...files.filter((f) => !/(\.|-)(test|spec)\.|(^|\/)tests?\//.test(f)));
        // hunks of removed lines, the ones naming what the broken check calls (its routes, functions) first
        const hunks = [];
        let file = "";
        for (const l of diff.split("\n")) {
            if (l.startsWith("+++") || l.startsWith("index "))
                continue;
            if (l.startsWith("--- ")) {
                file = l.slice(6);
                continue;
            }
            if (l.startsWith("@@")) {
                hunks.push({ file, text: l.replace(/^@@ -(\d+)(?:,\d+)? .*/, "// (old line $1)"), hits: 0 });
                continue;
            }
            if (l.startsWith("-") && hunks.length)
                hunks[hunks.length - 1].text += `\n${l.slice(1)}`;
        }
        for (const h of hunks) {
            h.hits = focus.reduce((n, f) => n + h.text.split(f).length - 1, 0);
            // a rewritten file is one huge hunk: keep only the lines around what the check calls (40 after, 6 before each hit)
            if (h.hits && h.text.length > max / 2) {
                const lines = h.text.split("\n"), keepL = new Set();
                lines.forEach((l, i) => { if (focus.some((f) => l.includes(f)))
                    for (let k = Math.max(0, i - 6); k <= Math.min(lines.length - 1, i + 40); k++)
                        keepL.add(k); });
                h.text = lines.map((l, i) => (keepL.has(i) ? l : keepL.has(i - 1) ? "// …" : null)).filter((l) => l !== null).join("\n");
            }
        }
        const keep = hunks.filter((h) => h.text.includes("\n")).map((h, i) => ({ ...h, i })).sort((x, y) => y.hits - x.hits || x.i - y.i);
        if (!keep.length)
            return "";
        const picked = [];
        let size = 0;
        for (const h of keep) {
            if (size + h.text.length > max && picked.length)
                continue;
            picked.push(h);
            size += h.text.length;
        }
        picked.sort((x, y) => x.i - y.i);
        const text = picked.map((h, k) => `${k === 0 || picked[k - 1].file !== h.file ? `// file: ${h.file}\n` : ""}${h.text}`).join("\n");
        return `\nCODE ${key} REMOVED (from before its first commit; the parts the broken check uses first; bring back what it needs, adapted to the current code):\n\`\`\`\n${text.slice(0, max + 2000)}${picked.length < keep.length ? "\n…(more removed code not shown)" : ""}\n\`\`\``;
    }
    catch {
        return "";
    }
}
/** What a check calls: the URL paths (/api/orders, /events) and imported names in its test files. */
export function focusOf(cwd, testCmd) {
    const out = new Set();
    for (const f of checkPathsOf(cwd, testCmd)) {
        let src = "";
        try {
            src = readFileSync(join(cwd, f), "utf8");
        }
        catch {
            continue;
        }
        for (const m of src.matchAll(/['"`](\/(?:api|events)[\w/:-]*)/g)) {
            out.add(m[1].replace(/\/:?\w*\$?\{?.*$/, "").replace(/\/$/, "") || m[1]);
            // routers that match path parts (parts[1] === 'orders') instead of whole paths
            for (const seg of m[1].split("/").slice(2, 4))
                if (/^[a-z][\w-]{2,}$/.test(seg)) {
                    out.add(`'${seg}'`);
                    out.add(`"${seg}"`);
                }
        }
        for (const m of src.matchAll(/import\s*\{([^}]+)\}/g))
            for (const n of m[1].split(",")) {
                const x = n.trim().split(/\s+as\s+/)[0];
                if (x.length > 3)
                    out.add(x);
            }
    }
    return [...out].filter(Boolean).slice(0, 40);
}
export function checkPathsOf(cwd, testCmd) {
    const words = testCmd.split(/[\s;&|]+/).map((w) => w.split("::")[0]).filter((w) => w && !w.startsWith("-") && !/^(npx|npm|node|python3?|pytest|jest|vitest|mocha|sh|bash|test|true|run|exec)$/.test(w));
    return [...new Set([...missingCheckPaths(cwd, testCmd), ...words.filter((w) => existsSync(join(cwd, w)))])];
}
/**
 * `node --test tests/grid/`: since Node 21 the arguments are file globs, and a folder is loaded as a module
 * ("Cannot find module …/tests/grid"), so the check fails while every test passes (GridSight US0021, 53/53).
 * A folder argument of `node --test` becomes the glob of the test files under it.
 */
export function nodeTestDirs(cmd, cwd) {
    return cmd.replace(/(\bnode\s+(?:[^;&|\n]*?\s)?--test\b)([^;&|\n]*)/g, (_all, head, rest) => head + rest.replace(/(^|\s)(?!-)([^\s'"*?{]+?)\/?(?=\s|$)/g, (m, sp, w) => {
        try {
            return statSync(join(cwd, w)).isDirectory() ? `${sp}'${w.replace(/\/$/, "")}/**/*.{test,spec}.{mjs,cjs,js,ts,mts}'` : m;
        }
        catch {
            return m;
        }
    }));
}
function run(cmd, args, cwd, timeoutMs = 20_000, extraEnv = {}) {
    // its own process group, so a timeout kills the whole tree: killing only the shell left hung `node --test` children
    // running for hours (DineFlow US0403)
    return new Promise((res) => {
        const child = spawn(cmd, args, { cwd, detached: true, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", NO_COLOR: "1", ...extraEnv } });
        let out = "", size = 0, timedOut = false;
        const add = (b) => { if (size < 16 * 1024 * 1024) {
            out += b.toString();
            size += b.length;
        } };
        child.stdout?.on("data", add);
        child.stderr?.on("data", add);
        const timer = setTimeout(() => { timedOut = true; try {
            process.kill(-child.pid, "SIGKILL");
        }
        catch {
            try {
                child.kill("SIGKILL");
            }
            catch { /* gone */ }
        } }, timeoutMs);
        child.on("error", (e) => { clearTimeout(timer); res({ code: 1, out: `${out}${errMsg(e)}`.trim() }); });
        child.on("close", (code) => { clearTimeout(timer); res({ code: timedOut ? 1 : code ?? 1, out: out.trim(), ...(timedOut ? { timedOut: true } : {}) }); });
    });
}
/**
 * A fingerprint of the work in the folder (tracked changes and untracked files), so the no-progress stop counts real
 * edits as progress: US0412 was stopped after 46 min of edits to orders.ts and server.mjs because its check kept
 * saying the same last file was missing.
 */
export async function workFingerprint(cwd) {
    const d = await run("git", ["diff", "HEAD"], cwd, 20_000);
    const u = await run("git", ["ls-files", "--others", "--exclude-standard"], cwd, 20_000);
    const h = createHash("sha1").update(d.out);
    for (const f of u.out.split("\n").filter((x) => x && !x.startsWith(".stitap/"))) {
        try {
            const st = statSync(join(cwd, f));
            h.update(`${f}:${st.size}:${st.mtimeMs}`);
        }
        catch { /* gone */ }
    }
    return h.digest("hex").slice(0, 12);
}
/** Files named in a card's "REUSE FIRST" section (absolute paths; a folder counts by its code files). */
export function reuseFirstSources(body) {
    const m = body.match(/\nREUSE FIRST[^\n]*\n([\s\S]*?)\n\s*\n/);
    if (!m)
        return [];
    const out = [];
    for (const line of m[1].split("\n"))
        for (const p of line.match(/\/[^\s,()]+/g) ?? []) {
            try {
                if (statSync(p).isDirectory())
                    for (const f of readdirSync(p)) {
                        if (/\.(m?[jt]s|py)$/.test(f))
                            out.push(join(p, f));
                    }
                else if (/\.(m?[jt]s|py|html|css)$/.test(p))
                    out.push(p);
            }
            catch { /* not there */ }
        }
    return [...new Set(out)].map((path) => ({ path }));
}
/** Every name the test files import from the module node complained about, that the module does not export. */
export function missingExportsHint(cwd, paths, out) {
    const m = out.match(/requested module '([^']+)' does not provide an export named '(\w+)'/);
    if (!m)
        return "";
    const spec = m[1];
    const files = [];
    for (const p of paths) {
        try {
            const st = statSync(join(cwd, p));
            if (st.isDirectory()) {
                for (const f of readdirSync(join(cwd, p)))
                    if (/\.(m?[jt]s)$/.test(f))
                        files.push(join(p, f));
            }
            else
                files.push(p);
        }
        catch { /* gone */ }
    }
    const wanted = new Set();
    let modPath = "";
    for (const f of files) {
        let t = "";
        try {
            t = readFileSync(join(cwd, f), "utf8");
        }
        catch {
            continue;
        }
        for (const im of t.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) {
            if (im[2] !== spec)
                continue;
            modPath ||= resolve(cwd, f, "..", spec);
            for (const n of im[1].split(",")) {
                const name = n.trim().split(/\s+as\s+/)[0].replace(/^type\s+/, "");
                if (name)
                    wanted.add(name);
            }
        }
    }
    if (!modPath || !wanted.size)
        return "";
    let src = "";
    try {
        src = readFileSync(modPath, "utf8");
    }
    catch {
        return "";
    }
    const have = new Set();
    for (const x of src.matchAll(/export\s+(?:default\s+)?(?:async\s+)?(?:function\*?|const|let|var|class|interface|type|enum)\s+(\w+)/g))
        have.add(x[1]);
    for (const x of src.matchAll(/export\s*\{([^}]*)\}/g))
        for (const n of x[1].split(",")) {
            const name = n.trim().split(/\s+as\s+/).pop();
            if (name)
                have.add(name);
        }
    const missing = [...wanted].filter((n) => !have.has(n));
    if (!missing.length)
        return "";
    return `MISSING EXPORTS — the test imports ${missing.length} name(s) that ${relative(cwd, modPath)} does not export: ${missing.join(", ")}. ` +
        `Node reports only the first one. Add and export ALL of them in ${relative(cwd, modPath)} (implement each to match how the test uses it), or remove them from the test only if the card does not need them; then run the check again.`;
}
/**
 * A browser test whose Playwright wants a browser build that is not downloaded ("Executable doesn't exist at
 * …/ms-playwright/chromium_headless_shell-1255/…"): the project installed its own, newer playwright, and downloads need the
 * owner. The harness's playwright-core matches the browsers on this machine; say how to load it (GridSight US0241 spent
 * two attempts looking for another browser, 2026-12-07).
 */
export function playwrightBrowserHint(out, harnessPkg = join(dirname(dirname(dirname(new URL(import.meta.url).pathname))), "package.json"), cache = join(process.env.HOME ?? "", "Library/Caches/ms-playwright")) {
    const m = out.match(/Executable doesn't exist at \S*ms-playwright[\\/]([a-z_]+-\d+)/i);
    if (!m)
        return undefined;
    let have = [];
    try {
        have = readdirSync(cache).filter((d) => /^(chromium|chromium_headless_shell|firefox|webkit)-\d+$/.test(d));
    }
    catch { /* no cache */ }
    return `BROWSER NOT DOWNLOADED — the playwright this test loads wants ${m[1]}, which is not on this machine${have.length ? ` (installed: ${have.join(", ")})` : ""}. ` +
        "Do NOT run `npx playwright install` or download anything, and do not look for another browser. Load the harness's playwright-core, which matches the installed browsers: " +
        `\`import { createRequire } from "node:module"; const { chromium } = createRequire(${JSON.stringify(harnessPkg)})("playwright-core");\` ` +
        "instead of require/import of the project's own 'playwright' or 'playwright-core'; then run the check again.";
}
/** What to tell a worker whose check was killed for running too long. */
export function checkTimeoutHint(cmd, seconds) {
    const node = /\bnode\b[^;&|]*--test\b/.test(cmd);
    return `CHECK TIMED OUT — \`${cmd}\` was still running after ${seconds} s and was killed, so it fails even if every test printed above passed. ` +
        "A test never finished: something keeps waiting (an open server or socket, an unread or uncancelled stream, an SSE connection, a timer or interval, an awaited promise that never resolves). " +
        (node ? "In node --test: give each test a time limit (`test(name, { timeout: 5000 }, fn)`) so the stuck one fails by name; close servers with `server.closeAllConnections()` before `server.close()`; " +
            "cancel stream readers (`await reader.cancel()`) and abort fetches; clear timers; note `reader.read()` takes no callback, it returns a promise. " : "") +
        "Run the check yourself with a short limit, find the test that does not finish, and fix that test or the code it waits on.";
}
const tail = (s, n = 4000) => (s.length > n ? `…${s.slice(-n)}` : s);
const INTERRUPT_LIMIT = 5;
let shChecks;
/** Does this machine's sh honour -n (read, do not run)? StackBlitz's shell runs the command anyway, so every card's check
 *  "failed to parse" and was blocked before it started (playground, 2026-12-26). There, the check itself tells. */
const shCanCheck = () => (shChecks ??= spawnSync("/bin/sh", ["-n", "-c", "exit 7"], { timeout: 5000 }).status === 0);
/** sh -n on a command: the parse error's first line, or null when the shell accepts it. */
export function badShell(cmd) {
    if (!shCanCheck())
        return null;
    const r = spawnSync("/bin/sh", ["-n", "-c", cmd], { encoding: "utf8", timeout: 5000 });
    if (r.status === 0)
        return null;
    return (r.stderr || r.stdout || `exit ${r.status}`).split("\n").map((l) => l.replace(/^\/bin\/sh: (-c: )?(line \d+: )?/, "")).filter(Boolean)[0] ?? `exit ${r.status}`;
}
export class KanbanBoard {
    rt;
    /** background work started by a finished card (capability wiki pages); shutdown waits for it */
    pending = new Set();
    /** wiki pages of worktree cards, written once their work is merged into the main checkout */
    afterMerge = new Map();
    pendingAbort = new AbortController();
    working = new Set();
    /** Card sessions still finishing (after their runners were interrupted at shutdown), waited for at most `ms`. */
    async settleWork(ms = 15_000) { let t; await Promise.race([Promise.allSettled([...this.working]), new Promise((r) => { t = setTimeout(r, ms); })]); clearTimeout(t); }
    async drain() { while (this.pending.size)
        await Promise.allSettled([...this.pending]); }
    /** cancel background work still running (its open model request would keep the process alive after shutdown) */
    abortPending() { this.pendingAbort.abort(); this.pendingAbort = new AbortController(); }
    active = new Set();
    /** named boards, the active board, saving/restoring, and links between tickets on any board */
    boards;
    /** projects: named groups of boards with their working folders */
    projects;
    /** fetch used to ask container registries whether pinned images exist (tests replace it) */
    imageFetch;
    /**
     * Set while a swarm Manager (swarm.ts) runs this process's board: the Manager assigns cards (health, cool-down, load), so
     * tick() must not run the board's own model allocation as well. GridSight 2026-12-08: with use_free_agents on, the two
     * took US0245 from each other 483 times in 45 minutes (Manager → mistral, allocator → the idle agent) and it never started.
     */
    swarmManaged = false;
    constructor(rt) {
        this.rt = rt;
        this.boards = new Boards(rt, this);
        this.projects = new Projects(rt, this);
    }
    isActive(id) { return this.active.has(id); }
    get cfg() { return this.rt.cfg.data.kanban; }
    /** Tickets of one board (default: the active board), highest priority first. */
    list(status, boardId) {
        const id = boardId ?? this.boards.activeId();
        return this.rt.db.listRecords("kanban").filter((c) => c.board === id && (!status || c.status === status))
            .sort((a, b) => b.priority - a.priority || a.created_at - b.created_at);
    }
    /** Tickets of every board. */
    listAll(status) {
        this.boards.activeId();
        return this.rt.db.listRecords("kanban").filter((c) => !status || c.status === status).sort((a, b) => b.priority - a.priority || a.created_at - b.created_at);
    }
    /** Look a card up by id or by key (PT-12, case-insensitive). */
    get(ref) {
        if (!ref)
            return null;
        const direct = this.rt.db.getRecord("kanban", ref);
        if (direct)
            return direct;
        const k = ref.toUpperCase();
        return this.rt.db.listRecords("kanban").find((c) => c.key?.toUpperCase() === k) ?? null;
    }
    need(ref) { const c = this.get(ref); if (!c)
        throw new Error(`no card ${ref}`); return c; }
    save(c) { c.updated_at = Date.now(); this.rt.db.putRecord("kanban", c.id, c); this.rt.emitEvent("*", { type: "kanban", card: c }); }
    /** the kanban section of the config (read-only use outside this class) */
    get settings() { return this.cfg; }
    get numbering() { return this.cfg.numbering; } // defaults in config.ts: MF / US / BG, 3 feature digits, 1 story digit
    /** The next main-feature key: MF001, MF002 … numbered across every board. */
    featureKey() {
        const n = this.numbering, re = new RegExp(`^${n.feature_prefix}(\\d{${n.feature_digits}})$`);
        let max = 0;
        for (const c of this.rt.db.listRecords("kanban")) {
            const m = c.key?.match(re);
            if (m)
                max = Math.max(max, Number(m[1]));
        }
        return `${n.feature_prefix}${String(max + 1).padStart(n.feature_digits, "0")}`;
    }
    /** The feature number of a main-feature key (MF010 → "010"), or null when the key is not one. */
    featureNumber(key) {
        const n = this.numbering;
        return new RegExp(`^${n.feature_prefix}(\\d{${n.feature_digits}})$`).exec(key ?? "")?.[1] ?? null;
    }
    /** The next child key under a main feature: MF010 → US0101, US0102 … (bugs: BG0101 …). */
    childKey(featureKey, type = "task") {
        const n = this.numbering, num = this.featureNumber(featureKey);
        if (!num)
            throw new Error(`${featureKey} is not a main-feature key (like ${n.feature_prefix}${"1".padStart(n.feature_digits, "0")})`);
        const prefix = type === "bug" ? n.bug_prefix : n.story_prefix;
        const re = new RegExp(`^${prefix}${num}(\\d+)$`);
        let max = 0;
        for (const c of this.rt.db.listRecords("kanban")) {
            const m = c.key?.match(re);
            if (m)
                max = Math.max(max, Number(m[1]));
        }
        return `${prefix}${num}${String(max + 1).padStart(n.story_digits, "0")}`;
    }
    /** Why a story/bug cannot be created under `parent`: it needs a main feature (MF###) to belong to. */
    needFeature(p, parent) {
        const n = this.numbering, board = p.board ?? this.boards.activeId();
        const open = this.list(undefined, board).filter((c) => c.type === "epic" && this.featureNumber(c.key)).slice(0, 8).map((c) => `${c.key} "${c.title}"`);
        return `"${p.title}" needs a main feature: ${parent ? `${parent} is not one (main features are ${n.feature_prefix}${"1".padStart(n.feature_digits, "0")}, ${n.feature_prefix}${"2".padStart(n.feature_digits, "0")} …)` : "no parent given"}. `
            + `First create the main feature (action=create, type=epic), then each user story with parent=<its ${n.feature_prefix} key>; the stories are numbered after it (${n.story_prefix}0011 …). `
            + (open.length ? `Main features on this board: ${open.join(", ")}.` : "This board has no main feature yet.");
    }
    create(p) {
        const now = Date.now();
        const status = p.status ?? (p.type === "epic" ? "backlog" : "ready");
        const parent = p.parent ? this.get(p.parent)?.key ?? p.parent : undefined;
        if (p.key && this.get(p.key))
            throw new Error(`ticket key ${p.key} is already used`);
        const folder = p.folder ? this.projects.checkFolder(p.board ?? this.boards.activeId(), p.folder) : undefined;
        // epic first, then its stories: an epic is the next main feature (MF010), a story or bug is numbered after its feature (US0101)
        if (!p.key && p.type !== "epic" && !this.featureNumber(parent))
            throw new Error(this.needFeature(p, parent));
        const key = p.key?.toUpperCase() ?? (p.type === "epic" ? this.featureKey() : this.childKey(parent, p.type));
        const c = { id: shortId("k_"), board: p.board ?? this.boards.activeId(), key, type: p.type ?? "task", title: p.title, body: p.body ?? "", status, priority: p.priority ?? 0,
            depends_on: (p.depends_on ?? []).map((d) => this.get(d)?.id ?? d), review: !!p.review, comments: [], created_at: now, updated_at: now, attempts: 0,
            ...(parent ? { parent } : {}), ...(p.links?.length ? { links: p.links } : {}), ...(p.acceptance?.length ? { acceptance: p.acceptance } : {}),
            ...(p.test_cmd ? { test_cmd: p.test_cmd } : {}), ...(p.spec ? { spec: p.spec } : {}), ...(p.cwd ? { cwd: p.cwd } : {}), ...(folder ? { folder } : {}), ...(p.functional?.length ? { functional: p.functional } : {}),
            ...(p.kind ? { kind: p.kind } : {}), ...(p.writes_tests ? { writes_tests: true } : {}), ...(p.review_flags?.length ? { review_flags: p.review_flags } : {}), ...(p.tools?.length ? { tools: p.tools } : {}), ...(p.assignee && p.assignee !== "local" ? { assignee: p.assignee } : {}), ...(p.section ? { section: p.section } : {}), ...(p.summary ? { summary: p.summary } : {}), ...(p.test_cases?.length ? { test_cases: p.test_cases } : {}), ...(p.files?.length ? { files: p.files } : {}), ...(p.exports && Object.keys(p.exports).length ? { exports: p.exports } : {}), ...(p.order !== undefined ? { order: p.order } : {}), ...(p.test_timeout_s ? { test_timeout_s: p.test_timeout_s } : {}),
            history: [{ at: now, from: null, to: status, by: "user", reason: "created" }], commits: [] };
        this.save(c);
        this.rollup(c.parent);
        this.boards.resolvePending(c);
        return c;
    }
    update(ref, patch, meta = {}) {
        const c = this.need(ref);
        // hybrid mode: a local card that gets blocked goes straight to the external worker (kanban.escalate_to, e.g. "claude")
        // instead of waiting for a person — no card sits blocked for hours. Missing tests / a malformed check stay with a person.
        const escalateTo = this.cfg.escalate_to;
        let escalated = false;
        if (patch.status === "blocked" && c.status !== "blocked" && escalateTo && escalateTo !== "local" && isLocal({ ...c, ...patch }) && c.type !== "epic"
            && !/test files missing|test command malformed/.test(meta.reason ?? "")) {
            patch = { ...patch, status: "ready", assignee: escalateTo };
            escalated = true;
        }
        const n = { ...c, ...patch };
        if (patch.status && patch.status !== c.status)
            n.history = [...(c.history ?? []), { at: Date.now(), from: c.status, to: patch.status, by: meta.by ?? "agent", ...(meta.reason ? { reason: meta.reason } : {}) }];
        this.save(n);
        // a card that stops being worked here (done, blocked, re-queued or handed to an external worker) gives up its commit-key
        // lock, or the hook refuses every other commit until the next run
        if (!this.active.has(n.id) && (n.status !== "running" || !isLocal(n)))
            this.releaseLock(n);
        if (escalated)
            this.comment(n.id, `Blocked for the local model (${meta.reason ?? "no progress"}); handed to ${escalateTo} (kanban.escalate_to) so it does not wait for a person.`, "system");
        // board memory: a card that just finished adds its lessons and its one-line episode (no model call)
        if (patch.status === "done" && c.status !== "done" && n.type !== "epic") {
            try {
                const k = `kanban_memory:${n.board ?? "default"}`;
                this.rt.db.setMeta(k, remember(this.boardMemory(n.board), n));
            }
            catch { /* memory is optional */ }
        }
        this.rollup(n.parent);
        return n;
    }
    comment(ref, text, by = "agent", reply_to) {
        const c = this.need(ref);
        if (reply_to && !c.comments.some((x) => x.id === reply_to))
            throw new Error(`no comment ${reply_to} on ${c.key ?? c.id}`);
        c.comments.push({ id: shortId("c_"), at: Date.now(), by, text, ...(reply_to ? { reply_to } : {}) });
        this.save(c);
        return c;
    }
    /** Delete a card that has not been worked (used when a plan is re-imported in more detail). */
    remove(ref) {
        const c = this.get(ref);
        return c ? this.removeCard(c.id) : false;
    }
    /** Delete a card and clean up what pointed at it: dependencies and links on any board. */
    removeCard(id) {
        const c = this.rt.db.getRecord("kanban", id);
        if (!c)
            return false;
        this.rt.db.deleteRecord("kanban", c.id);
        for (const o of this.rt.db.listRecords("kanban")) {
            const dep = o.depends_on.includes(c.id), ref = (o.refs ?? []).some((r) => r.key === (c.key ?? "").toUpperCase()), lnk = (o.links ?? []).includes(c.key ?? "");
            if (!dep && !ref && !lnk)
                continue;
            o.depends_on = o.depends_on.filter((d) => d !== c.id);
            o.refs = (o.refs ?? []).filter((r) => r.key !== (c.key ?? "").toUpperCase());
            if (o.links)
                o.links = o.links.filter((l) => l !== c.key);
            this.rt.db.putRecord("kanban", o.id, o);
        }
        this.rt.emitEvent("*", { type: "kanban", card: { ...c, status: "removed" } });
        this.rollup(c.parent);
        return true;
    }
    /** An epic is running while any child runs/is ready, blocked if a child is, done when all children are done. */
    rollup(parentKey) {
        if (!parentKey)
            return;
        const epic = this.get(parentKey);
        if (!epic || epic.type !== "epic")
            return;
        const kids = this.rt.db.listRecords("kanban").filter((c) => c.parent === epic.key);
        if (!kids.length)
            return;
        const st = kids.every((k) => k.status === "done") ? "done" : kids.some((k) => k.status === "blocked") ? "blocked"
            : kids.some((k) => k.status === "running" || k.status === "review" || k.status === "done") ? "running" : kids.every((k) => k.status === "backlog") ? "backlog" : "ready"; // all drafts: the epic is a draft too
        if (st !== epic.status) {
            epic.history = [...(epic.history ?? []), { at: Date.now(), from: epic.status, to: st, by: "system", reason: "child cards changed" }];
            epic.status = st;
            this.save(epic);
        }
    }
    // ── git ───────────────────────────────────────────────────────
    cwdOf(c) {
        if (c.worktree?.cwd && existsSync(c.worktree.cwd))
            return c.worktree.cwd;
        return this.projectDirOf(c);
    }
    /** The card's project folder in the main checkout (never its worktree): where the capability index lives. */
    projectDirOf(c) {
        const base = expandHome(c.cwd || this.projects.folderFor(c.board, c.folder) || this.boards.projectOf(c.board) || this.projects.primary(this.projects.ofBoard(c.board))?.path || this.cfg.cwd || this.rt.defaultCwd());
        return isAbsolute(base) ? base : resolve(base);
    }
    async gitDir(cwd) {
        const r = await run("git", ["rev-parse", "--absolute-git-dir"], cwd);
        return r.code === 0 && r.out ? r.out.split("\n")[0] : null;
    }
    /** Record a commit on the card (idempotent on hash). */
    linkCommit(ref, commit) {
        const c = this.need(ref);
        const hash = commit.hash.trim();
        if (!/^[0-9a-f]{7,40}$/i.test(hash))
            throw new Error(`not a commit hash: ${hash}`);
        const list = c.commits ?? [];
        if (!list.some((x) => x.hash.startsWith(hash) || hash.startsWith(x.hash)))
            list.push({ hash, message: commit.message ?? "", at: Date.now() });
        return this.update(c.id, { commits: list });
    }
    /** Find commits whose message starts with the card key and link them. Returns the number of new links. */
    async syncCommits(ref) {
        const c = this.need(ref);
        if (!c.key)
            return 0;
        const cwd = this.cwdOf(c);
        if (!(await this.gitDir(cwd)))
            return 0;
        const r = await run("git", ["log", "--all", "-i", `--grep=^${c.key}\\b`, "--format=%H%x09%s"], cwd);
        if (r.code !== 0)
            return 0;
        const known = new Set((c.commits ?? []).map((x) => x.hash));
        let added = 0;
        for (const line of r.out.split("\n").filter(Boolean)) {
            const [hash, ...msg] = line.split("\t");
            if (!known.has(hash)) {
                this.linkCommit(c.id, { hash, message: msg.join("\t") });
                added++;
            }
        }
        return added;
    }
    async beginGit(c) {
        const cwd = this.cwdOf(c);
        const gd = await this.gitDir(cwd);
        if (!gd)
            return;
        const head = (await run("git", ["rev-parse", "HEAD"], cwd)).out;
        const stash = (await run("git", ["stash", "create"], cwd)).out; // snapshot of uncommitted work; leaves the tree alone
        const branch = (await run("git", ["rev-parse", "--abbrev-ref", "HEAD"], cwd)).out;
        this.update(c.id, { branch, checkpoint: { head, ...(stash ? { stash } : {}), at: Date.now() } });
        if (this.cfg.enforce_commit_keys && c.key) {
            try {
                // --git-path: inside a worktree the hooks live in the main repository's hooks folder, not the worktree's git dir
                const hooksDir = resolve(cwd, (await run("git", ["rev-parse", "--git-path", "hooks"], cwd)).out.split("\n")[0] || join(gd, "hooks"));
                const hookPath = join(hooksDir, "commit-msg");
                const existing = existsSync(hookPath) ? readFileSync(hookPath, "utf8") : "";
                if (!existing || existing.includes(HOOK_MARK)) {
                    mkdirSync(hooksDir, { recursive: true });
                    writeFileSync(hookPath, HOOK);
                    chmodSync(hookPath, 0o755);
                    writeFileSync(join(gd, "stitap-card"), c.key);
                    this.writeExternalKeys(gd);
                }
            }
            catch (e) {
                log.warn(`kanban: could not install commit hook: ${errMsg(e)}`);
            }
        }
    }
    /**
     * The check passed but the worker never committed (seen: a model re-checking finished work for hours instead of running
     * git commit). Commit the card's own files — its listed files and the paths its check runs — under its key, so a
     * finished card is not failed for a missing commit. Nothing else in the working tree is touched. (cfg kanban.auto_commit)
     */
    /**
     * The test files a card that writes its own tests is checked with (the files whose test names match its check's name
     * filter). They are the card's work too: US01526's tests/maps.test.ts was never committed, because only card.files
     * were checked, so a clean checkout lost the card's tests.
     */
    ownTestFiles(c) {
        if (!c.test_cmd || !this.writesOwnTests(c))
            return [];
        const cwd = this.cwdOf(c);
        const pat = namePattern(cwd, c.test_cmd);
        return pat === undefined ? [] : testFilesMatching(cwd, pat);
    }
    async autoCommit(c) {
        if (this.cfg.auto_commit === false || !c.key || !c.test_cmd)
            return false;
        const cwd = this.cwdOf(c);
        if (!(await this.gitDir(cwd)))
            return false;
        const t = await this.runTests(c.id);
        if (t.code !== 0)
            return false;
        // the paths the check runs (pytest legal → legal/, python scripts/x.py → scripts/x.py): words of the command that exist on disk
        const checkPaths = c.test_cmd.split(/[\s;&|]+/).map((w) => w.split("::")[0]).filter((w) => w && !w.startsWith("-") && existsSync(join(cwd, w)));
        const paths = [...new Set([...(c.files ?? []).filter((f) => existsSync(join(cwd, f))), ...checkPaths, ...this.ownTestFiles(c)])]
            .filter((p) => p && p !== "." && !p.startsWith("..") && !isAbsolute(p));
        if (!paths.length)
            return false;
        // also the new or changed files those files import (seen: a component committed without the helper it imports, so a
        // clean checkout failed the type check)
        for (const extra of importClosure(cwd, paths))
            if (!paths.includes(extra))
                paths.push(extra);
        const add = await run("git", ["add", "--", ...paths], cwd);
        if (add.code !== 0)
            return false;
        const staged = await run("git", ["diff", "--cached", "--name-only"], cwd);
        if (!staged.out.trim())
            return false;
        const msg = `${c.key}: ${c.title}\n\nCommitted by the harness: the card's check \`${c.test_cmd}\` passed but the worker did not commit.`;
        const r = await run("git", ["commit", "-m", msg], cwd);
        if (r.code !== 0) {
            log.warn(`kanban: auto-commit failed: ${tail(r.out, 300)}`);
            return false;
        }
        this.comment(c.id, `The check passed but the work was not committed; the harness committed ${staged.out.trim().split("\n").length} file(s) under ${c.key}.`, "system");
        await this.syncCommits(c.id).catch(() => 0);
        return true;
    }
    /** Null when the card's work is in git under its key; otherwise what is missing. Cards outside a git repo are not checked. */
    async uncommitted(c) {
        if (!this.cfg.enforce_commit_keys || !c.key || c.type === "epic")
            return null;
        const cwd = this.cwdOf(c);
        if (!(await this.gitDir(cwd)))
            return null;
        await this.syncCommits(c.id).catch(() => 0);
        const problems = [];
        if (!this.need(c.id).commits?.length)
            problems.push(`no commit message starts with ${c.key}. Commit the work as "${c.key}: …". If the files were already complete before this ticket, record that with: git commit --allow-empty -m "${c.key}: already done by <KEY>"`);
        // files the worker wrote in its session count too, not only the ones the card lists: the reopened US0405 copied
        // apps/console/auth.mjs and apps/console/public/m/ and was marked done with them untracked
        let written = [];
        try {
            written = this.sessionCalls(c).filter((k) => ["write_file", "patch"].includes(k.name)).map((k) => String(k.args.path ?? k.args.file ?? ""))
                .filter(Boolean).map((f) => relative(cwd, resolve(cwd, f))).filter((f) => !f.startsWith("..") && !f.startsWith(".stitap/") && existsSync(join(cwd, f)));
        }
        catch { /* no session */ }
        const mine = [...new Set([...(c.files ?? []), ...this.ownTestFiles(c), ...written])];
        if (mine.length) {
            const r = await run("git", ["status", "--porcelain", "--", ...mine], cwd);
            const dirty = r.code === 0 ? r.out.split("\n").filter(Boolean).map((l) => l.replace(/^\s*\S+\s+/, "")) : [];
            if (dirty.length)
                problems.push(`not committed (new or modified): ${dirty.join(", ")}`);
        }
        return problems.length ? `Work not committed:\n- ${problems.join("\n- ")}` : null;
    }
    async endGit(c) {
        const gd = await this.gitDir(this.cwdOf(c));
        if (gd) {
            try {
                rmSync(join(gd, "stitap-card"), { force: true });
            }
            catch { /* ignore */ }
        }
        await this.syncCommits(c.id).catch(() => 0);
    }
    // ── tests ─────────────────────────────────────────────────────
    /**
     * The JavaScript tools a card's done command runs through npx/npm when the project has no package.json yet. Measured with
     * Flint 40B: the first cookie card's check was "npx tsc --noEmit && npx eslint …" in an empty folder; no card set the project
     * up, and the worker spent two hours reading the spec and searching the disk for a project that did not exist.
     */
    missingBase(c) {
        if (!c.test_cmd || c.kind === "base" || existsSync(join(this.cwdOf(c), "package.json")))
            return [];
        if (!/(^|[\s;&|(])(npx|npm|pnpm|yarn)\s/.test(c.test_cmd))
            return [];
        const tools = [...c.test_cmd.matchAll(/\bnpx\s+(?:--?[\w-]+(?:=\S+)?\s+)*([@\w][\w@/.-]*)/g)].map((m) => m[1]);
        return [...new Set(tools.length ? tools : ["npm"])];
    }
    /** The setup card that gives the project what its cards' checks run (one per board and folder, reused while it is open). */
    baseCard(c, tools) {
        const cwd = this.cwdOf(c);
        const open = this.list().find((x) => x.kind === "base" && x.status !== "done" && this.cwdOf(x) === cwd);
        if (open)
            return open;
        const PKG = { tsc: ["typescript"], eslint: ["eslint", "@eslint/js", "typescript-eslint"], vitest: ["vitest"], jest: ["jest"], tsx: ["tsx"], playwright: ["@playwright/test"], prettier: ["prettier"] };
        const pkgs = [...new Set(tools.flatMap((t) => PKG[t] ?? (t === "npm" ? [] : [t])))];
        const ts = tools.includes("tsc"), lint = tools.includes("eslint");
        const steps = [
            "Run npm init -y, then set \"private\": true and \"type\": \"module\" in package.json.",
            pkgs.length ? `Install the tools the board's checks run: npm install --save-dev ${pkgs.join(" ")}` : "",
            ts ? "Write tsconfig.json: strict true, target ES2022, module and moduleResolution NodeNext, include [\"src\"], noEmit true." : "",
            ts ? "Write src/index.ts containing only: export {}; (tsc needs one input file; later cards add the real code)." : "",
            lint ? "Write eslint.config.js (flat config): export default tseslint.config(js.configs.recommended, ...tseslint.configs.recommended), importing js from \"@eslint/js\" and tseslint from \"typescript-eslint\"." : "",
            "Write .gitignore with node_modules/ and dist/.",
            `Commit package.json, package-lock.json and these files with a message starting with the card key.`,
        ].filter(Boolean);
        const check = ["test -f package.json", ...(ts ? ["npx --no-install tsc --noEmit"] : []), ...(lint ? ["npx --no-install eslint ."] : []),
            ...tools.filter((t) => !["tsc", "eslint", "npm"].includes(t)).map((t) => `npx --no-install ${t} --version`)].join(" && ");
        const card = this.create({ title: `Set up the project base (${pkgs.length ? pkgs.join(", ") : "package.json"})`, type: "task", parent: c.parent, board: c.board, cwd: c.cwd,
            kind: "base", priority: (c.priority ?? 0) + 1, test_cmd: check,
            files: ["package.json", ...(ts ? ["tsconfig.json"] : []), ...(lint ? ["eslint.config.js"] : [])],
            body: [`The project folder has no package.json, but ${c.key ?? c.id} and later cards check their work with: ${c.test_cmd}`,
                "This card only sets up the project so those checks can run. Do not write any feature code and do not read the design spec.", "",
                "STEPS", ...steps.map((x, i) => `${i + 1}. ${x}`)].join("\n"),
            acceptance: [`${check} exits 0`, "No feature code is written"] });
        return card;
    }
    /**
     * Whether the card must write its own check's tests: marked so, or the check runs a test path that does not exist
     * and no other open card on the board will provide it (no tests card, no card listing a file there). Without this a
     * card like "pytest operations -q" with no operations/ folder is told "the tests are provided" and can never pass.
     */
    writesOwnTests(c) {
        if (c.writes_tests)
            return true;
        if (!c.test_cmd || c.kind === "tests")
            return false;
        const miss = missingCheckPaths(this.cwdOf(c), c.test_cmd).map((p) => p.replace(/^\.\//, "").replace(/\/$/, ""));
        if (!miss.length)
            return false;
        // a card that names the missing test files itself (its files or its text) writes them: an open "tests" card elsewhere
        // on the board blocked GridSight's UI cards, whose bodies say "write tests/ui/shell.test.mjs" (2026-12-07)
        const own = (m) => (c.files ?? []).some((f) => f === m || f.startsWith(m + "/")) || `${c.body ?? ""}\n${(c.acceptance ?? []).join("\n")}`.includes(m);
        if (miss.every(own))
            return true;
        const others = this.list(undefined, c.board).filter((x) => x.id !== c.id && x.status !== "done" && x.type !== "epic");
        return !others.some((x) => x.kind === "tests" || (x.files ?? []).some((f) => miss.some((m) => f === m || f.startsWith(m + "/"))));
    }
    missingTestFiles(c) {
        if (!c.test_cmd || c.kind === "tests" || c.writes_tests)
            return []; // the card that WRITES the tests may not need them to exist yet
        const cwd = this.cwdOf(c);
        return [...c.test_cmd.matchAll(/(?:^|\s)((?:\.\/)?tests?\/[\w./-]+\.(?:m?js|ts))\b/g)].map((m) => m[1]).filter((p) => !existsSync(join(cwd, p)));
    }
    /**
     * The card's done checks without changing its state: files built (no placeholders), work committed under the key,
     * and the test command. A worker's goal loop asks this after each turn instead of a judge model; the reason carries
     * the real failure (the test output), which is what the next turn needs to fix.
     */
    /** Merge the base branch into a worktree card that conflicted with it before; the conflict as a sentence, or "". */
    async catchUpWithBase(c) {
        const w = c.worktree;
        if (!w?.path || !w.branch || !w.base || !existsSync(w.path))
            return "";
        if (!(c.comments ?? []).some((k) => /^(Merge conflict with |Could not merge )/.test(k.text)))
            return "";
        const git = (...a) => run("git", a, w.path);
        const inMerge = (await git("rev-parse", "-q", "--verify", "MERGE_HEAD")).code === 0;
        if (!inMerge) {
            const behind = Number((await git("rev-list", "--count", `HEAD..${w.base}`)).out.trim() || "0");
            if (!(behind > 0))
                return "";
            if ((await git("status", "--porcelain")).out.trim())
                return ""; // the agent's work in progress: never merged over
            const m = await git("-c", "user.name=stitaP", "-c", "user.email=harness@example.invalid", "-c", "core.hooksPath=/dev/null", "merge", "--no-edit", w.base);
            if (m.code === 0)
                return ""; // merged cleanly: the check below runs on the result
        }
        const files = (await git("diff", "--name-only", "--diff-filter=U")).out.split("\n").filter(Boolean);
        if (!files.length)
            return "";
        return `merge conflict with ${w.base}, left in your worktree to resolve: ${files.join(", ")}. Open each file, keep BOTH sides (main's code and yours), remove the <<<<<<< ======= >>>>>>> markers, run the card's check and the tests of the files you touched, then \`git add -A && git commit --no-edit\`.`;
    }
    async quickCheck(ref) {
        const c = this.need(ref);
        // a card sent back for a merge conflict is not done until its branch holds main: its own check kept passing in the old
        // worktree, so the board called it done before the agent did anything and the merge conflicted again (GridSight
        // US0082/US0091, 2026-11-29). Merge main in; on a conflict leave the markers for the agent and say which files.
        const conflict = await this.catchUpWithBase(c);
        if (conflict)
            return { done: false, reason: conflict };
        if (c.files?.length || (c.exports && Object.keys(c.exports).length)) {
            const bad = [...checkBuilt(this.cwdOf(c), c.files, c.exports), ...stubFiles(this.cwdOf(c), c.files)];
            if (bad.length)
                return { done: false, reason: `not built yet: ${bad.join("; ")}` };
        }
        if (c.test_cmd) {
            const t = await this.runTests(c.id);
            if (t.code !== 0)
                return { done: false, reason: `the definition of done \`${c.test_cmd}\` exits ${t.code}:\n${tail(t.output, 1200)}` };
        }
        // the card's own source files must compile: Node runs .ts without type checks, so a check can pass while tsc fails
        // (US01523 ended "done" a minute after the after-edit note showed its tsc errors, then broke US0146/US0141/US0142)
        if (c.test_cmd && this.cfg.compile_gate !== false && c.files?.length) {
            const errs = await compileErrors(c.files.filter((f) => /\.(m?[jt]sx?|cts|py)$/.test(f)), this.cwdOf(c)).catch(() => []);
            if (errs.length)
                return { done: false, reason: `the definition of done needs the card's files to compile, and they do not:\n${errs.slice(0, 12).map((e) => `- ${e}`).join("\n")}` };
        }
        // retried for breaking earlier cards: its own check passing is not enough (US01518 "finished" in 7 minutes on that)
        if (/^breaks the check of/.test(c.last_failure ?? "")) {
            const broken = await this.regressions(c);
            if (broken.length)
                return { done: false, reason: `earlier cards still break — their checks passed before this card:\n${broken.map((b) => `- ${b.key}: \`${b.cmd}\` → exit ${b.code}\n${tail(b.out, 500)}`).join("\n")}` };
        }
        let unsaved = await this.uncommitted(c);
        if (unsaved && await this.autoCommit(c))
            unsaved = await this.uncommitted(this.need(c.id));
        if (unsaved)
            return { done: false, reason: unsaved };
        return { done: true, reason: c.test_cmd ? `\`${c.test_cmd}\` passes and the work is committed under ${c.key ?? c.id}` : "files built and committed" };
    }
    /** The card's check run before the worker starts, as a prompt section: what already passes and what is left. */
    async stateNote(c) {
        try {
            const q = await this.quickCheck(c.id);
            const failing = /^(not built yet|the definition of done|earlier cards still break)/.test(q.reason);
            const what = q.done
                ? "The definition of done already passes and the work is committed. Check the acceptance criteria against the existing files; if they hold, finish now with your report, otherwise make only the missing change."
                : failing
                    ? `The check does not pass yet: ${q.reason}\nMake it pass.`
                    : `The definition of done ALREADY PASSES on the files as they are; only this is missing: ${q.reason}\nCheck the acceptance criteria against the existing files, change only what they still need, commit with ${c.key ?? "the card key"}, and finish.`;
            return `\n\nCURRENT STATE (the card's check, run just now):\n${what}`;
        }
        catch {
            return "";
        }
    }
    /**
     * A card writing its own tests whose name filter only matches OTHER cards' tests: `npm test -- fleet` passed on
     * US01524's "evFleet: …" tests while US01523 had none. The card's tests are the files its commits or its uncommitted
     * work touch. Empty when there is no filter, no git, or one matching file is the card's.
     */
    async othersTestsOnly(c, cwd) {
        const pat = namePattern(cwd, c.test_cmd ?? "");
        if (pat === undefined || !c.key)
            return [];
        const files = testFilesMatching(cwd, pat);
        if (!files.length)
            return []; // hollowCheck already says no test matches
        const log = await run("git", ["log", "--all", "-i", `--grep=^${c.key}\\b`, "--name-only", "--format="], cwd);
        const st = await run("git", ["status", "--porcelain", "--untracked-files=all"], cwd);
        if (log.code !== 0 || st.code !== 0)
            return [];
        const mine = new Set([...log.out.split("\n"), ...st.out.split("\n").map((l) => l.slice(3))].map((l) => l.trim()).filter(Boolean));
        if (files.some((f) => mine.has(f)))
            return [];
        return [`the check filters tests by name "${pat}", and the only tests it runs belong to other cards (${files.slice(0, 4).join(", ")}). ` +
                `This card's own tests are missing: write them in a new file with names containing "${pat}" that check this card's acceptance criteria.`];
    }
    /** Fixed-answer stub routes in the files this card changed (committed under its key, or uncommitted now). */
    async stubRoutesOf(c, cwd) {
        if (!c.key)
            return [];
        const log = await run("git", ["log", "--all", "-i", `--grep=^${c.key}\\b`, "--name-only", "--format="], cwd);
        const st = await run("git", ["status", "--porcelain", "--untracked-files=all"], cwd);
        const files = [...new Set([...(log.code === 0 ? log.out.split("\n") : []), ...(st.code === 0 ? st.out.split("\n").map((l) => l.slice(3)) : [])].map((l) => l.trim()).filter((f) => /\.(m?[jt]s|cjs|py)$/.test(f) && !/(^|\/)(tests?|__tests__)\/|\.test\./.test(f)))];
        const found = [];
        for (const f of files) {
            try {
                for (const r of stubRoutes(readFileSync(join(cwd, f), "utf8")))
                    found.push(`${f}: ${r}`);
            }
            catch { /* deleted or unreadable */ }
        }
        if (found.length < 3)
            return [];
        return [`${found.length} route(s) answer a fixed value whatever the request (${found.slice(0, 6).join("; ")}${found.length > 6 ? "; …" : ""}). ` +
                "Stubs only make a 404 check pass: they shadow the real routes and fake the data. Map each path to the real module or the existing route that does the work, or remove the call from the screen."];
    }
    /** Run the card's test command. The result is stored on the card. */
    /**
     * The project's readiness check: the command in <project>/.stitap/ready-check (first line that is not a comment), else
     * kanban.ready_cmd; null when the project has none. Many workers share one checkout, so one worker's half-written file
     * can stop the app for all (DineFlow 2026-12-06: a duplicate import in routes/index.ts stopped the server and every
     * other card's tests failed for reasons that were not theirs).
     */
    async readyCheck(c) {
        const cwd = this.cwdOf(c);
        let cmd = "";
        try {
            cmd = readFileSync(join(cwd, ".stitap", "ready-check"), "utf8").split("\n").map((l) => l.trim()).find((l) => l && !l.startsWith("#")) ?? "";
        }
        catch { /* none */ }
        cmd ||= String(this.cfg.ready_cmd ?? "");
        if (!cmd)
            return null;
        const r = await run("/bin/sh", ["-c", cmd], cwd, Number(this.cfg.ready_timeout_s ?? 60) * 1000, { PATH: checkPath(cwd) });
        const out = r.out.slice(-2000);
        // exact paths only: a basename such as index.ts matched another card's broken file (DineFlow US0463 took the blame for
        // US04511's rider.ts/index.ts and was blocked)
        const mine = r.code !== 0 && (c.files ?? []).some((f) => out.includes(f));
        return { ok: r.code === 0, out, cmd, mine };
    }
    async runTests(ref) {
        const c = this.need(ref);
        if (!c.test_cmd)
            throw new Error(`${c.key ?? c.id} has no test_cmd`);
        const cwd = this.cwdOf(c);
        clearLeftovers(cwd);
        const r = await run("/bin/sh", ["-c", nodeTestDirs(c.test_cmd, cwd)], cwd, (c.test_timeout_s ?? this.cfg.test_timeout_s ?? 600) * 1000, { PATH: checkPath(cwd) });
        // node stops at the FIRST missing export ("does not provide an export named X"), so a model fixes one name per run, or
        // none: list every name the check's test files import from that module and the module lacks (DineFlow US0417 missed six
        // and spent hours on the first)
        if (r.code !== 0 && /does not provide an export named/.test(r.out)) {
            const hint = missingExportsHint(cwd, checkPathsOf(cwd, c.test_cmd ?? ""), r.out);
            if (hint)
                r.out += `\n\n${hint}`;
        }
        // the check never finished and was killed: say so, or the worker sees only the tests that passed and "exit 1" (US0403
        // on DineFlow: an SSE test kept a stream open, the check hung for 10 minutes each try, and two attempts saw only "✔ …")
        if (r.timedOut)
            r.out += `\n\n${checkTimeoutHint(c.test_cmd, c.test_timeout_s ?? this.cfg.test_timeout_s ?? 600)}`;
        // a failing npm-script check: show what npm really ran (a doubled argument or a placeholder script is then visible)
        if (r.code !== 0) {
            const ran = expandNpmCheck(cwd, c.test_cmd);
            if (ran)
                r.out += `\n\nThe check ran: \`${ran}\` (npm expands the script from package.json and adds the words after \`--\`).`;
        }
        if (r.code !== 0) {
            const hint = outsidePathHint(cwd, r.out);
            if (hint)
                r.out += `\n\n${hint}`;
        }
        if (r.code !== 0) {
            const hint = playwrightBrowserHint(r.out);
            if (hint)
                r.out += `\n\n${hint}`;
        }
        // the check runs a test folder or file that does not exist (pytest exit 4 "no tests ran" / "file or directory not
        // found"): say where to create it in the failure itself — US0185 got this once in its prompt, then saw only "no tests
        // ran" for an hour and never wrote the test file
        if (r.code !== 0) {
            const cmd = c.test_cmd ?? "";
            const miss = missingCheckPaths(cwd, cmd);
            if (miss.length)
                r.out += `\n\nMISSING TEST FILES: \`${cmd}\` runs ${miss.map((p) => `\`${p}\``).join(", ")}, which do${miss.length === 1 ? "es" : ""} not exist. ` +
                    (this.writesOwnTests(c) ? `Write the card's tests there now with write_file (for example ${miss.map((p) => /\.[a-z]+$/.test(p) ? p : `${p.replace(/\/$/, "")}/${/pytest|python/.test(cmd) ? "test_card.py" : "card.test.mjs"}`).join(", ")}), then run the check again.` : "Copy the provided tests there first.");
        }
        // a check the card wrote itself must be able to fail: refuse one that passes without proving anything
        if (r.code === 0 && this.writesOwnTests(c)) {
            const hollow = [...hollowCheck(cwd, c.test_cmd), ...await this.othersTestsOnly(c, cwd), ...await this.stubRoutesOf(c, cwd)];
            if (hollow.length) {
                r.code = 1;
                r.out += `\n\nHOLLOW CHECK — the check passed but proves nothing:\n${hollow.map((x) => `- ${x}`).join("\n")}\n` +
                    "A check must fail when the work is missing or broken. Make it test the real thing (read the file and check its content, run the code, or call the service). " +
                    "If the service cannot run on this machine, do not fake a pass: make that part of the check fail with a clear message and comment on this card that it needs the service.";
            }
        }
        // reuse first (kanban.reuse_required: block | warn | off): a card whose READY TOOLS hold a tested module from an earlier
        // project (an example project or another of the owner's projects) must build on it — copy and adapt, or import —
        // instead of writing the same thing again. DineFlow US0401/US0402 matched cookie-company modules and used none.
        if (r.code === 0 && this.cfg.reuse_required !== "off") {
            const miss = await this.reuseMissing(c, cwd);
            if (miss.length) {
                const text = `REUSE MISSING — ready, tested code from earlier projects covers this card, and none of it was used:\n${miss.map((m) => `- ${m.id}: ${m.summary}\n  source: ${m.path}`).join("\n")}\n` +
                    "Copy the source into this project (keep its structure, change names, data paths and settings for this project) or import it, then make the check pass again. " +
                    "If it truly does not fit, put one line `NO REUSE: <the reason>` (at least 6 words) at the top of the card's main file; a person reads that reason.";
                if (this.cfg.reuse_required === "warn")
                    this.comment(c.id, text, "system");
                else {
                    r.code = 1;
                    r.out += `\n\n${text}`;
                }
            }
        }
        // pinned container images must exist on their registry: a model invents names and versions (kartoza/vroom:0.24.0) and
        // writes tests that assert the same invented strings, so the check alone cannot catch it (kanban.verify_images)
        if (r.code === 0 && c.files?.length && this.cfg.verify_images !== false) {
            const gone = await missingImages(cwd, c.files, this.imageFetch).catch(() => []);
            if (gone.length) {
                r.code = 1;
                r.out += `\n\nIMAGE NOT FOUND — the check passed, but ${gone.length === 1 ? "this pinned image does" : "these pinned images do"} not exist:\n${gone.map((g) => `- ${g.ref} (in ${g.file}; ${g.registry}${g.registry === "ghcr.io" ? " says missing or private" : " says missing"})`).join("\n")}\n` +
                    "Never guess an image name or version. Find the project's official image on its README or registry page (web_search / docs_lookup), pin a real release tag, and update the tests that assert it.";
            }
        }
        // knowledge vault: a public page, label or invoice must not print an owner-marked placeholder (it shows "Pending")
        if (r.code === 0 && c.files?.length) {
            const leaks = vaultLeaks(cwd, c.files, readVault(cwd, c.spec));
            if (leaks.length) {
                r.code = 1;
                r.out += `\n\nVAULT — public-facing files print owner-marked placeholder values:\n${leaks.map((l) => `- ${l.file} prints the ${l.name}`).join("\n")}\n` +
                    "These values are placeholders until the owner confirms them: show \"Pending\" (or the pending status) there instead, and keep the value only in test data or internal config.";
            }
        }
        const res = { at: Date.now(), cmd: c.test_cmd, code: r.code, output: tail(r.out) };
        this.update(c.id, { test_result: res });
        return res;
    }
    /** Move a card to done only if its tests pass. */
    async complete(ref, by = "agent") {
        let c = this.need(ref);
        const retry = (detail = "") => this.failStatus(c.id, detail);
        // the board order is the plan: a ticket is not done before the tickets it depends on
        const done = new Set(this.listAll("done").map((x) => x.id));
        const waiting = c.depends_on.filter((d) => !done.has(d)).map((d) => this.get(d)?.key ?? d);
        if (waiting.length) {
            this.comment(c.id, `Cannot be done yet: it depends on ${waiting.join(", ")}, which ${waiting.length === 1 ? "is" : "are"} not done.`, "system");
            return { card: c.status === "done" || c.status === "running" && !this.active.has(c.id) ? this.update(c.id, { status: "ready" }, { by: "system", reason: "dependencies not done" }) : c, passed: false, detail: `waiting on ${waiting.join(", ")}` };
        }
        // the model API refused for load (429 rate limit, 503 overloaded): not the card's fault and not an attempt. Back off
        // (5, 10, 20, 30 min) and try again; counted as an ordinary failure it blocked DineFlow US0456 after two 429s in a row
        if (by === "worker" && /^\s*Error\b/.test(c.result ?? "") && /rate limit|\b429\b|Too Many Requests|\b50[23]\b|overloaded|cannot reach model server|UND_ERR_SOCKET|ECONNRESET|ETIMEDOUT|ENOTFOUND|socket hang up|fetch failed/i.test(c.result ?? "")) {
            const n = (c.rate_limited ?? 0) + 1, wait = Math.min(30, 5 * 2 ** (n - 1)) * 60_000, at = Date.now() + wait;
            this.comment(c.id, `The model API refused or could not be reached (${(c.result ?? "").match(/429|Too Many Requests|50[23]|overloaded|rate limit|cannot reach model server|UND_ERR_SOCKET|ECONNRESET|ETIMEDOUT|ENOTFOUND|socket hang up|fetch failed/i)?.[0]}); this attempt is not counted. Next try after ${new Date(at).toLocaleTimeString()} (back-off ${Math.round(wait / 60_000)} min).`, "system");
            return { card: this.update(c.id, { status: "ready", attempts: Math.max(0, c.attempts - 1), rate_limited: n, retry_after: at }, { by: "system", reason: "model API rate limited" }), passed: false, detail: "model API rate limited" };
        }
        // a worker whose session ended in an error did not finish, whatever is on disk
        if (by === "worker" && /^\s*Error\b/.test(c.result ?? "")) {
            this.comment(c.id, `The worker session ended with an error, so the work is not counted: ${(c.result ?? "").slice(0, 300)}`, "system");
            return { card: this.update(c.id, { status: retry("worker session ended with an error") }, { by: "system", reason: "worker error" }), passed: false, detail: "worker session ended with an error" };
        }
        if (c.files?.length || (c.exports && Object.keys(c.exports).length)) {
            const bad = [...checkBuilt(this.cwdOf(c), c.files, c.exports), ...stubFiles(this.cwdOf(c), c.files)];
            if (bad.length) {
                this.comment(c.id, `Not built yet:\n- ${bad.join("\n- ")}`, "system");
                return { card: this.update(c.id, { status: retry(`not built: ${bad.join("; ")}`) }, { by: "system", reason: "files or exports missing" }), passed: false, detail: `not built: ${bad.join("; ")}` };
            }
        }
        // the work must be in git under the ticket key: committed, nothing of it left untracked or modified
        let unsaved = await this.uncommitted(c);
        if (unsaved && await this.autoCommit(c))
            unsaved = await this.uncommitted(this.need(c.id));
        if (unsaved) {
            // failing tests are the real problem: report them, not "not committed" (which reads the same every attempt and
            // hid US01517's wrong-folder test behind the same-failure block)
            const t0 = c.test_cmd && !this.missingTestFiles(c).length ? await this.runTests(c.id) : undefined;
            if (t0 && t0.code !== 0) {
                const detail = `tests failed (exit ${t0.code}): ${failureLine(t0.output)}`;
                this.comment(c.id, `Tests failed (exit ${t0.code}): \`${t0.cmd}\`\n${tail(t0.output, 1500)}\n\nAlso not committed yet (commit once the check passes):\n${unsaved.replace(/^Work not committed:\n/, "")}`, "system");
                return { card: this.update(c.id, { status: retry(detail) }, { by: "system", reason: "tests failed" }), passed: false, detail };
            }
            this.comment(c.id, unsaved, "system");
            return { card: this.update(c.id, { status: retry(unsaved) }, { by: "system", reason: "work not committed" }), passed: false, detail: unsaved };
        }
        c = this.need(c.id);
        if (!c.test_cmd)
            return { card: this.update(c.id, { status: c.review ? "review" : "done" }, { by, reason: c.files?.length ? "files and exports present" : undefined }), passed: true, detail: c.files?.length ? "files and exports present" : "no test_cmd" };
        const missing = this.missingTestFiles(c);
        if (missing.length) {
            this.comment(c.id, `Cannot verify: test file(s) missing: ${missing.join(", ")}. Copy the reference tests into the project first.`, "system");
            return { card: this.update(c.id, { status: "blocked" }, { by: "system", reason: "test files missing" }), passed: false, detail: `missing ${missing.join(", ")}` };
        }
        const t = await this.runTests(c.id);
        if (t.code === 0) {
            // screen gate: the card's pages must not look up ids they lack, load files a browser cannot run, or call routes the
            // server does not have (kanban.screen_gate: block | warn | off). DineFlow 2026-12-06: five screens were blank with
            // every card's tests green
            const sg = this.cfg.screen_gate ?? "block";
            if (sg !== "off" && c.files?.length) {
                const cwd = this.cwdOf(c);
                const pages = cardPages(cwd, c.files);
                const all = pages.length ? screenProblems(cwd, pages) : [];
                const mine = all.filter((p) => c.files.includes(p.page) || c.files.some((f) => p.detail.includes(f)));
                if (mine.length && sg === "block") {
                    this.comment(c.id, `Screen check failed: the tests pass, but the screen this card builds will not work in a browser:\n${formatScreenProblems(mine)}\nFix these, run the tests again, and commit.`, "system");
                    return { card: this.update(c.id, { status: retry(`screen check: ${mine[0].kind} ${mine[0].page}`) }, { by: "system", reason: "screen check failed" }), passed: false, detail: `screen check: ${mine.length} problem(s)` };
                }
                const notes = sg === "warn" ? all : all.filter((p) => !mine.includes(p));
                if (notes.length)
                    this.comment(c.id, `Screen note (not blocking${sg === "warn" ? "" : ": these come from other cards' files"}):\n${formatScreenProblems(notes.slice(0, 8))}`, "system");
            }
            if (this.cfg.verify !== false && this.wantsVerification(c)) {
                const v = await this.verify(c.id);
                if (!v.ok) {
                    const bad = v.checks.filter((x) => !x.ok).map((x) => `✖ ${x.name}: ${x.detail}`).join("\n");
                    this.comment(c.id, `Verification failed (evidence: ${v.evidenceDir}):\n${tail(bad, 2500)}`, "system");
                    return { card: this.update(c.id, { status: retry("verification failed") }, { by: "system", reason: "verification failed" }), passed: false, detail: "verification failed" };
                }
            }
            // regression gate: the checks of finished cards must still pass after this card's change
            const broken = await this.regressions(c);
            if (broken.length) {
                const detail = `breaks the check of ${broken.map((b) => b.key).join(", ")}`;
                // its own check passes now: lock its test files, so the next attempts fix the code instead of rewriting the test
                // (DineFlow US0451: after passing 6/6 it rewrote its own test on attempts 3-4 and went back to 3/7)
                const locked = this.lockTests(c);
                this.comment(c.id, `This card's own check passes, but it breaks earlier cards (their checks passed before):\n${broken.map((b) => `- ${b.key}: \`${b.cmd}\` → exit ${b.code}\n${tail(b.out, 600)}`).join("\n")}\nFix the change so those checks pass again.${locked.length ? `\nLocked now that they pass (in .stitap-protected): ${locked.join(", ")}. Change the code, not these tests.` : ""}`, "system");
                return { card: this.update(c.id, { status: retry(detail) }, { by: "system", reason: "breaks earlier cards" }), passed: false, detail };
            }
            // reuse gate: a new file that re-exports what an existing module already does (kanban.reuse_gate: warn | block | off)
            const dups = this.cfg.reuse_gate === "off" ? [] : this.duplicates(c);
            if (dups.length) {
                const text = dups.map((d) => `- ${d.file} exports ${d.names.join(", ")}, which ${d.existing} already exports — import it instead of keeping a second copy`).join("\n");
                if (this.cfg.reuse_gate === "block") {
                    this.comment(c.id, `Reuse gate: this card rewrites code the project already has:\n${text}`, "system");
                    return { card: this.update(c.id, { status: retry(`duplicates ${dups[0].existing}`) }, { by: "system", reason: "duplicates existing code" }), passed: false, detail: `duplicates ${dups[0].existing}` };
                }
                this.comment(c.id, `Reuse note (not blocking): this card may rewrite code the project already has:\n${text}`, "system");
            }
            this.harvest(c, by);
            return { card: this.update(c.id, { status: c.review ? "review" : "done" }, { by, reason: this.cfg.verify !== false && this.wantsVerification(c) ? "tests and verification passed" : "tests passed" }), passed: true, detail: "tests passed" };
        }
        // the app itself does not start: not this card's doing unless the error names one of its files. Then the attempt is
        // not counted and the card waits; otherwise the worker is told the app does not start because of its own file
        const env = await this.readyCheck(c).catch(() => null);
        if (env && !env.ok && !env.mine && by === "worker") {
            const at = Date.now() + 5 * 60_000;
            this.comment(c.id, `Tests failed, but the project's ready check fails too (\`${env.cmd}\`), and the error does not name this card's files: another card's unfinished change broke the shared app. This attempt is not counted; the card waits 5 minutes.\n${tail(env.out, 800)}`, "system");
            return { card: this.update(c.id, { status: this.active.has(c.id) ? "running" : "ready", attempts: Math.max(0, c.attempts - 1), retry_after: at, env_wait_at: Date.now() }, { by: "system", reason: "environment broken by another card" }), passed: false, detail: "environment broken by another card" };
        }
        const envNote = env && !env.ok ? `\n\nTHE APP DOES NOT START (\`${env.cmd}\` fails) and the error names your file — fix that first:\n${tail(env.out, 800)}` : "";
        this.comment(c.id, `Tests failed (exit ${t.code}): \`${t.cmd}\`\n${tail(t.output, 1500)}${envNote}`, "system");
        return { card: this.update(c.id, { status: retry(`tests failed (exit ${t.code}): ${failureLine(t.output)}`) }, { by: "system", reason: "tests failed" }), passed: false, detail: `tests failed (exit ${t.code})` };
    }
    /**
     * The status after a failed attempt. The same failure as the previous attempt `kanban.same_failure_limit` times in a
     * row (default 2) blocks the card with the doctor's diagnosis instead of spending the remaining attempts on it.
     */
    failStatus(id, detail) {
        const c = this.need(id);
        const sig = failureSignature(detail);
        const same = sig && c.last_failure === sig ? (c.same_failures ?? 1) + 1 : 1;
        this.update(id, { last_failure: sig, same_failures: same });
        if (this.active.has(id))
            return "running";
        // out of attempts only because it breaks earlier cards: split the repair into one small card per broken card
        // (its own check passes, so the card itself works; two attempts at the regressions are enough to know it needs help)
        const outOfTries = c.attempts >= Number(this.cfg.split_after ?? 2);
        if (outOfTries && /^breaks the check of /.test(detail) && this.cfg.split_regressions !== false) {
            const made = this.splitRegressions(this.need(id), detail);
            if (made.length)
                return "ready"; // it waits on the new cards (depends_on), then gets a fresh attempt to close
        }
        // a restore card made before cards carried the removed code: add it and give one fresh round instead of blocking
        const outOfAttempts = () => c.attempts >= (this.cfg.max_attempts ?? 5) || (same >= Number(this.cfg.same_failure_limit ?? 2) && c.attempts >= 2);
        if (outOfAttempts() && /^Restore (\S+) after (\S+):/.test(c.title) && !/REMOVED \(from before/.test(c.body ?? "")) {
            const [, broken, parentKey] = c.title.match(/^Restore (\S+) after (\S+):/);
            const parent = this.get(parentKey), old = this.get(broken);
            const code = parent && old?.test_cmd ? removedCode(this.cwdOf(parent), parentKey, parent.files ?? [], 7000, focusOf(this.cwdOf(c), old.test_cmd)) : "";
            if (code) {
                this.update(c.id, { body: `${c.body ?? ""}\n${code}`, attempts: 0, same_failures: 0 }, { by: "system", reason: "restore card given the removed code" });
                this.comment(c.id, `Blocked twice while looking for the old code; the harness added the code ${parentKey} removed (the parts ${broken}'s check uses) to this card and gave it fresh attempts. Read it here instead of with git show.`, "system");
                return "ready";
            }
        }
        if (c.attempts >= (this.cfg.max_attempts ?? 5))
            return "blocked";
        const limit = Number(this.cfg.same_failure_limit ?? 2);
        if (limit > 0 && same >= limit && c.attempts >= limit) {
            const doc = this.doctor(c);
            this.comment(id, `Blocked: ${same} attempts in a row failed the same way (${sig}), so another attempt is unlikely to help.` +
                (doc.length ? `\nCard doctor:\n- ${doc.join("\n- ")}` : "") + "\nA person should look at the card (or re-plan it); resume it when it is fixed.", "system");
            return "blocked";
        }
        return "ready";
    }
    /**
     * A card whose own check passes but which keeps breaking earlier cards' checks (a rewrite that dropped what they relied
     * on) gets one follow-up card per broken card: "make <its check> pass again without breaking <this card's check>". The
     * follow-ups run one after another (they edit the same files), the card waits on them (depends_on) and gets fresh
     * attempts to close. DineFlow US0451 used all five attempts on four regressions at once; one at a time is a card a
     * small model can finish.
     */
    splitRegressions(c, detail) {
        const keys = (detail.match(/^breaks the check of (.+)$/m)?.[1] ?? "").split(/,\s*/).map((k) => k.trim()).filter(Boolean);
        const already = new Set(this.list(undefined, c.board).filter((x) => (x.links ?? []).includes(c.key) && /^Restore /.test(x.title)).map((x) => x.title));
        const made = [];
        let prev;
        for (const k of keys) {
            const old = this.get(k);
            if (!old?.test_cmd)
                continue;
            const title = `Restore ${k} after ${c.key}: \`${old.test_cmd}\` passes again`;
            if (already.has(title))
                continue;
            const body = [
                `${c.key} (${c.title}) changed code that ${k} (${old.title}) relied on: ${k}'s check passed before ${c.key} and fails now.`,
                `Make \`${old.test_cmd}\` pass again WITHOUT breaking ${c.key}'s check \`${c.test_cmd}\` (both must pass; the check runs both).`,
                `Change the code, not the tests: both cards' tests are the specification.`,
                `How it worked before ${c.key}: find the commit before ${c.key}'s first one (\`git log --format=%h --grep=${c.key} --reverse | head -1\`, then use <that>^) and read the old code with \`git show <that>^:<file>\` for the files ${k}'s test uses. Bring that behaviour into the current code; do not revert ${c.key}'s work.`,
                `Files ${c.key} changed: ${(c.files ?? []).join(", ") || "(see its commits)"}.`,
                removedCode(this.cwdOf(c), c.key, c.files ?? [], 7000, focusOf(this.cwdOf(c), old.test_cmd)),
            ].filter(Boolean).join("\n");
            const n = this.create({ title, board: c.board, parent: c.parent, cwd: c.cwd, files: c.files, priority: c.priority, test_cmd: `${old.test_cmd} && ${c.test_cmd}`, summary: `regression of ${k} after ${c.key}`, body,
                depends_on: prev ? [prev.id] : [], ...(c.assignee ? { assignee: c.assignee } : {}) });
            this.update(n.id, { status: "ready", links: [c.key, k] }, { by: "system", reason: `split from ${c.key}` });
            made.push(n);
            prev = n;
        }
        if (made.length) {
            this.update(c.id, { depends_on: [...new Set([...(c.depends_on ?? []), ...made.map((m) => m.id)])], attempts: 0, same_failures: 0 }, { by: "system", reason: "split into regression cards" });
            this.comment(c.id, `Split: this card's own check passes, but it still breaks ${keys.join(", ")} after ${c.attempts} attempt(s). The harness made one card per broken check, run one after another: ${made.map((m) => m.key).join(", ")}. This card waits for them, then gets fresh attempts to close.`, "system");
        }
        return made;
    }
    /**
     * Add the test files of a card's check to the project's .stitap-protected (file tools never write there), with a note
     * naming the card. Returns the files newly locked. Shared helpers are not locked: only files named in the check.
     */
    lockTests(c) {
        if (!c.test_cmd)
            return [];
        const home = this.projectDirOf(c);
        const cwd = this.cwdOf(c);
        const own = checkPathsOf(cwd, c.test_cmd).filter((f) => /(\.|-)(test|spec)\.|(^|\/)tests?\//.test(f) && !f.endsWith("/"));
        // and the test helpers those tests import from the tests folder: rewriting a shared helper broke the check twice (US0451)
        const helpers = own.flatMap((f) => {
            let src = "";
            try {
                src = readFileSync(join(cwd, f), "utf8");
            }
            catch {
                return [];
            }
            return [...src.matchAll(/from\s+['"](\.{1,2}\/[^'"]+)['"]/g)].map((m) => relative(cwd, resolve(cwd, dirname(f), m[1]))).filter((h) => /^tests?\//.test(h) && existsSync(join(cwd, h)));
        });
        const files = [...new Set([...own, ...helpers])];
        if (!files.length)
            return [];
        const p = join(home, ".stitap-protected");
        let have = "";
        try {
            have = readFileSync(p, "utf8");
        }
        catch { /* new */ }
        const lines = have.split("\n").map((l) => l.trim());
        const add = files.filter((f) => !lines.includes(f));
        if (add.length) {
            try {
                writeFileSync(p, `${have}${have && !have.endsWith("\n") ? "\n" : ""}# locked by kanban: ${c.key}'s check passed\n${add.join("\n")}\n`);
            }
            catch {
                return [];
            }
        }
        return add;
    }
    /**
     * Strong copy-from matches (modules from example projects or other projects) that the card's files do not build on.
     * Used = a changed file imports it, or shares at least a fifth of its meaningful lines; `NO REUSE: <reason>` in a card
     * file opts out (logged on the card).
     */
    async reuseMissing(c, cwd) {
        const min = Number(this.cfg.reuse_min_score ?? 18);
        const strong = (c.reuse ?? []).filter((r) => r.kind === "module" && /^example:|^module:[^/]+\//.test(r.id) && r.score >= min && domainHits(r.hits).length >= 3 && namesSubject(r.id, r.hits, c.title, r.summary) && /^copy /.test(r.how ?? ""))
            .map((r) => ({ id: r.id, summary: r.summary.slice(0, 160), path: (r.how ?? "").replace(/^copy (or vendor )?/, "").replace(/ (into|\().*$/s, "").trim() }))
            .filter((r) => r.path.startsWith("/") && existsSync(r.path) && resolve(r.path).indexOf(resolve(cwd) + "/") !== 0).slice(0, 2);
        // sources a person or the design named on the card (a "REUSE FIRST" list of absolute paths): at least one must be used
        const named = reuseFirstSources(c.body ?? "").filter((x) => resolve(x.path).indexOf(resolve(cwd) + "/") !== 0);
        if (!strong.length && !named.length)
            return [];
        const st = await run("git", ["status", "--porcelain", "--untracked-files=all"], cwd);
        const log = c.key ? await run("git", ["log", "--all", "-i", `--grep=^${c.key}\\b`, "--name-only", "--format="], cwd) : { code: 1, out: "" };
        const changed = [...new Set([...(c.files ?? []), ...st.out.split("\n").map((l) => l.slice(3).trim()), ...(log.code === 0 ? log.out.split("\n") : [])].map((f) => f.trim()).filter((f) => f && /\.(m?[jt]s|py|html|css|json)$/.test(f)))];
        const texts = changed.map((f) => { try {
            return readFileSync(join(cwd, f), "utf8");
        }
        catch {
            return "";
        } }).filter(Boolean);
        if (!texts.length)
            return [];
        const optOut = texts.map((t) => t.match(/NO REUSE:\s*(.+)/)?.[1] ?? "").find((x) => x.trim().split(/\s+/).length >= 6);
        if (optOut) {
            if (!(c.comments ?? []).some((k) => k.text.includes(optOut.trim())))
                this.comment(c.id, `Worker chose not to reuse ${strong.map((m) => m.id).join(", ")}: ${optOut.trim()}`, "system");
            return [];
        }
        const lines = (t) => new Set(t.split("\n").map((l) => l.trim().replace(/\s+/g, " ")).filter((l) => l.length >= 20 && !/^(\/\/|\*|\/\*|#|import |export \{|\}|\)|return;)/.test(l)));
        const mine = new Set(texts.flatMap((t) => [...lines(t)]));
        const all = texts.join("\n");
        const unused = (m) => {
            const base = m.path.replace(/.*\//, "").replace(/\.\w+$/, "");
            if (new RegExp(`from ['"][^'"]*${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\.\\w+)?['"]`).test(all))
                return false;
            let src;
            try {
                src = lines(readFileSync(m.path, "utf8"));
            }
            catch {
                return null;
            }
            if (src.size < 5)
                return null; // too small to tell copied from not
            let same = 0;
            for (const l of src)
                if (mine.has(l))
                    same++;
            return same / src.size < 0.2;
        };
        const out = strong.filter((m) => unused(m) === true);
        const judged = named.map((m) => unused(m)).filter((u) => u !== null);
        if (judged.length && judged.every((u) => u === true))
            out.push({ id: "REUSE FIRST on this card", summary: `none of the ${named.length} named source(s) was used`, path: named.map((x) => x.path).join(", ") });
        return out;
    }
    /** The card doctor for this card (see doctor.ts). */
    doctor(c) {
        const cwd = this.cwdOf(c);
        const path = checkPath(cwd);
        const out = cardDoctor(cwd, { ...c, writes_tests: this.writesOwnTests(c) }, { missingPaths: missingCheckPaths, hasCommand: (n) => commandExists(cwd, n, path) });
        // a new file the card must write, while a ready tool already covers the same ground: say so before it is rewritten
        const fresh = (c.files ?? []).filter((f) => /\.(ts|mts|js|mjs|py)$/.test(f) && !cardFileExists(cwd, f));
        const strong = (c.reuse ?? []).filter((r) => domainHits(r.hits).length >= 2 && (r.score >= 8 && r.kind !== "module" || r.score >= 10)).slice(0, 2);
        if (fresh.length && strong.length)
            out.push(`${fresh.join(", ")} ${fresh.length === 1 ? "does" : "do"} not exist yet, and ${strong.map((r) => r.id).join(", ")} already ${strong.length === 1 ? "covers" : "cover"} this ground (see READY TOOLS). Build ${fresh.length === 1 ? "it" : "them"} on top of ${strong.length === 1 ? "it" : "them"} — call, configure or import — rather than writing the same thing again.`);
        return out;
    }
    /** Every capability source for a card's project: Tool Store, service packs, project modules, project and shared index. */
    async capabilities(c) { return this.capabilitiesAt(this.cwdOf(c), this.projectDirOf(c)); }
    /** The same for any project folder (the capability tool uses it outside a card); `home` holds the project index. */
    async capabilitiesAt(cwd, home = cwd) {
        const all = [];
        try {
            await this.rt.storeBridge.load();
            all.push(...storeCaps(this.rt.storeBridge.list()));
        }
        catch { /* store off */ }
        all.push(...packCaps(cwd));
        const here = resolve(home);
        all.push(...loadIndex(projectIndexPath(home)).caps);
        // shared index: packages and packs from anywhere; modules from other projects as copy-from sources
        for (const g of loadIndex(this.globalIndex()).caps) {
            if (g.kind === "module" && g.project === here)
                continue;
            all.push(g.kind === "module" && g.project ? { ...g, how: `copy or vendor ${join(g.project, g.source)} (built in another project${g.origin?.card ? ` by ${g.origin.card}` : ""}; its check: ${g.test ?? "none"})` } : g);
        }
        // finished example projects (the harness's examples/ and capabilities.examples): tested tools to copy, not rebuild
        const cc = this.rt.cfg.data.capabilities ?? {};
        if (cc.use_examples !== false) {
            const ownPacks = new Set(all.filter((x) => x.kind === "pack").map((x) => x.source.replace(/.*\//, "")));
            all.push(...exampleCaps(exampleRoots(cc.examples ?? []), here).filter((x) => !(x.kind === "pack" && ownPacks.has(x.source.replace(/.*\//, "")))));
        }
        // the project's modules as they are now come last: their summary, exports and how-to win over older index entries,
        // which keep what only the index knows (the card that built it, its check, how often it was used)
        all.push(...projectModuleCaps(cwd));
        const byId = new Map();
        for (const x of all)
            byId.set(x.id, { ...byId.get(x.id), ...x });
        // a module with a current wiki page matches on what the page says it does and how it is used, not only on its file
        // name and top comment (tracking.ts had six keywords and lost to a health-check script on a Traccar card)
        if (this.cfg.wiki !== false) {
            const idx = this.globalIndex();
            for (const [id, x] of byId) {
                if (x.kind !== "module")
                    continue;
                const page = readPage(idx, x, cwd);
                if (!page)
                    continue;
                const words = capWords(page.split(/\n## (?:CHECK|GOTCHAS)/)[0].slice(0, 2500));
                byId.set(id, { ...x, keywords: [...new Set([...x.keywords, ...words])].slice(0, 80), wiki: true });
            }
        }
        return [...byId.values()];
    }
    /** Match ready tools to the card and keep them on it (shown in its prompt, its tool list and its doctor notes). */
    async matchReuse(c) {
        if (this.cfg.reuse === false)
            return c;
        const own = new Set((c.files ?? []).map((f) => `module:${relative(this.cwdOf(c), resolve(this.cwdOf(c), f))}`));
        const m = matchCapabilities(cardWords(c), await this.capabilities(c), { title: c.title, max: Number(this.cfg.reuse_max ?? 6), exclude: (x) => own.has(x.id) });
        const reuse = m.map(({ cap, score, hits }) => ({ id: cap.id, kind: cap.kind, summary: (cap.summary || cap.name).slice(0, 240), ...(cap.how ? { how: cap.how } : {}), score, hits }));
        const update = { reuse };
        // ready Tool Store tools need use_tool in a narrow tool list; the capability tool calls finished modules
        if (c.tools?.length && reuse.length)
            update.tools = [...new Set([...c.tools, ...(reuse.some((r) => r.kind === "store") ? ["tool_search", "use_tool"] : []), "capability"])];
        return this.update(c.id, update);
    }
    globalIndex() { return globalIndexPath(this.rt.home, this.rt.cfg.data.capabilities?.global_path); }
    /** New code files of the card whose exports an existing module already has. */
    duplicates(c) {
        const cwd = this.cwdOf(c);
        const own = new Set((c.files ?? []).map((f) => relative(cwd, resolve(cwd, f))));
        const existing = projectModuleCaps(cwd).filter((x) => !own.has(x.source));
        return harvestCard(cwd, c).flatMap((n) => duplicateExports(n, existing).map((d) => ({ file: n.source, existing: d.cap.source, names: d.names })));
    }
    /**
     * The memory of finished work: record the card's code modules in the project and shared capability index, count the
     * ready tools it used, and store its tool-use mix (the board's reuse rate). Never fails the card.
     */
    harvest(c, by) {
        try {
            const cwd = this.cwdOf(c);
            // who built it: a swarm agent's name stays on the module (the wiki and the Manager's track record use it)
            const caps = harvestCard(cwd, c, by === "worker" && c.assignee && !isLocal(c) ? `worker:${c.assignee}` : by);
            const calls = this.sessionCalls(c);
            const usedIds = new Set();
            for (const k of calls) {
                if (k.name === "use_tool" && /^store:/.test(String(k.args.name ?? "")))
                    usedIds.add(String(k.args.name));
                if (k.name === "capability" && k.args.target)
                    usedIds.add(`module:${String(k.args.target)}`);
            }
            // a matched module the card's files import counts as used
            const src = (c.files ?? []).map((f) => { try {
                return readFileSync(join(cwd, f), "utf8");
            }
            catch {
                return "";
            } }).join("\n");
            for (const r of c.reuse ?? [])
                if (r.kind === "module" && src.includes(r.id.slice(7).replace(/\.\w+$/, "").replace(/^.*\//, "/")))
                    usedIds.add(r.id);
            const ready = calls.filter((k) => ["use_tool", "capability", "adopt", "tool_search"].includes(k.name)).length;
            this.update(c.id, { tool_use: { terminal: calls.filter((k) => k.name === "terminal").length, files: calls.filter((k) => ["read_file", "write_file", "patch"].includes(k.name)).length, ready, other: calls.length, ready_ids: [...usedIds] } });
            // the index lives in the main checkout: written into a card's worktree it would block the merge (untracked .stitap/)
            const home = this.projectDirOf(c);
            saveIndex(projectIndexPath(home), caps, { touch: [...usedIds] });
            const here = resolve(home);
            saveIndex(this.globalIndex(), caps.map((x) => ({ ...x, id: `module:${here.replace(/.*\//, "")}/${x.source}`, project: here })));
            // write the capability wiki pages for the modules this card built (never fails the card)
            if (caps.length && this.cfg.wiki !== false) {
                const prov = this.rt.providerFor("");
                const signal = this.pendingAbort.signal;
                const chat = async (system, user, maxTokens) => (await prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: user }], maxTokens, temperature: 0.2, stream: true, tier: "strong", signal })).content ?? "";
                const cardText = `${c.key}: ${c.title}\n${c.summary ?? ""}\nAcceptance:\n${(c.acceptance ?? []).join("\n")}\nFailures on the way: ${(c.comments ?? []).filter((k) => /failed|missing|timed out|stuck/i.test(k.text)).map((k) => k.text.slice(0, 200)).slice(-4).join(" | ")}`;
                const global = caps.map((x) => ({ ...x, id: `module:${here.replace(/.*\//, "")}/${x.source}`, project: here }));
                const write = () => {
                    const job = Promise.all(global.map((g) => buildPage(chat, this.globalIndex(), g, { cwd: here, card: cardText, test: c.test_cmd }).catch(() => null)))
                        .then((ps) => { const n = ps.filter(Boolean).length; if (n)
                        this.comment(c.id, `Wrote ${n} capability wiki page(s) so later cards can reuse this work from a short page.`, "system"); }).catch(() => { });
                    // shutdown waits for it: closing the database first crashed `kanban run` after US0429 ("database is not open")
                    this.pending.add(job);
                    void job.finally(() => this.pending.delete(job));
                };
                // a card in a worktree: its files reach the main checkout (where the page's source path points) only when merged;
                // written now, every page found no source and was silently dropped
                if (c.worktree)
                    this.afterMerge.set(c.id, write);
                else
                    write();
            }
            if (caps.length)
                this.comment(c.id, `Recorded ${caps.length} reusable module(s) in the capability index: ${caps.map((x) => `${x.source} (${(x.exports ?? []).slice(0, 4).join(", ")})`).join("; ")}. Later cards find them as READY TOOLS; \`capability call\` runs their functions.`, "system");
        }
        catch (e) {
            log.warn(`kanban: harvest failed: ${errMsg(e)}`);
        }
    }
    /** Backfill the capability index from cards already done (their code modules, with their checks). */
    harvestDone(boardId) {
        let cards = 0, modules = 0;
        for (const c of this.list("done", boardId)) {
            if (c.type === "epic" || !c.files?.length)
                continue;
            const cwd = this.cwdOf(c);
            const caps = harvestCard(cwd, c, "backfill");
            if (!caps.length)
                continue;
            cards++;
            modules += caps.length;
            const home = this.projectDirOf(c);
            saveIndex(projectIndexPath(home), caps);
            const here = resolve(home);
            saveIndex(this.globalIndex(), caps.map((x) => ({ ...x, id: `module:${here.replace(/.*\//, "")}/${x.source}`, project: here })));
        }
        return { cards, modules };
    }
    /** Tool calls made in the card's worker session(s). */
    sessionCalls(c) {
        if (!c.session_id)
            return [];
        const out = [];
        try {
            for (const m of this.rt.db.getMessages(c.session_id, { includeArchived: true })) {
                for (const tc of (m.tool_calls ?? [])) {
                    let args = {};
                    try {
                        args = typeof tc.arguments === "string" ? JSON.parse(tc.arguments || "{}") : tc.arguments ?? {};
                    }
                    catch { /* keep {} */ }
                    out.push({ name: tc.name ?? tc.function?.name ?? "", args });
                }
            }
        }
        catch { /* no session */ }
        return out;
    }
    /** Finished cards of the same board whose check passed before and fails now. */
    async regressions(c) {
        if (this.cfg.regression_gate === false)
            return [];
        const cwd = this.cwdOf(c);
        const seen = new Set();
        const out = [];
        for (const d of this.list("done", c.board)) {
            if (d.id === c.id || d.type === "epic" || !d.test_cmd || d.test_result?.code !== 0 || this.cwdOf(d) !== cwd || seen.has(d.test_cmd))
                continue;
            seen.add(d.test_cmd);
            clearLeftovers(cwd);
            const r = await run("/bin/sh", ["-c", nodeTestDirs(d.test_cmd, cwd)], cwd, 120_000, { PATH: checkPath(cwd) });
            if (r.code !== 0)
                out.push({ key: d.key ?? d.id, cmd: d.test_cmd, code: r.code, out: r.out });
            if (seen.size >= 15)
                break;
        }
        return out;
    }
    /** Browser verification runs at the phase gate (and for hand-made cards with a spec), not after every story of a phase. */
    wantsVerification(c) { return c.kind === "gate" || (!c.kind && !!(c.spec || c.functional?.length)); }
    /** Full phase verification (built, unit, navigate, screenshots, functional, regression). Evidence is stored on the card. */
    async verify(ref) {
        const c = this.need(ref);
        const rep = await verifyCard(this, c.id);
        this.update(c.id, { verification: { at: Date.now(), ok: rep.ok, report: join(rep.evidenceDir, "report.md"), shots: rep.shots.length } }, { by: "system", reason: `verification ${rep.ok ? "passed" : "failed"}` });
        return rep;
    }
    /** Write tests/verify/<phase>.verify.test.mjs from the card's spec. */
    genTests(ref) { return writeVerifyTest(this, ref); }
    /** Re-run tests for done cards; a failure reopens the card and files a linked bug. */
    async regression(ref) {
        const cards = (ref ? [this.need(ref)] : this.list("done")).filter((c) => c.test_cmd && c.type !== "epic");
        const out = [];
        for (const c of cards) {
            if (c.status !== "done" && ref === undefined)
                continue;
            if (this.missingTestFiles(c).length) {
                out.push(`${c.key} skipped (test files missing)`);
                continue;
            }
            const t = await this.runTests(c.id);
            if (t.code === 0) {
                out.push(`${c.key} ok`);
                continue;
            }
            const dup = this.list().find((b) => b.type === "bug" && b.links?.includes(c.key) && b.status !== "done");
            if (!dup && !this.featureNumber(c.parent)) {
                this.comment(c.id, `Regression: tests fail again (exit ${t.code}). Reopened; no bug filed because ${c.key} is not under a main feature.`, "system");
                this.update(c.id, { status: "ready", attempts: 0 }, { by: "system", reason: "regression" });
                out.push(`${c.key} FAILED → reopened`);
                continue;
            }
            const bug = dup ?? this.create({ title: `Regression: ${c.title}`, type: "bug", parent: c.parent, links: [c.key], priority: c.priority + 1, spec: c.spec, cwd: c.cwd, test_cmd: c.test_cmd,
                acceptance: [`\`${c.test_cmd}\` exits 0`], body: `Tests for ${c.key} now fail.\n\nCommand: ${c.test_cmd}\nExit code: ${t.code}\n\n${tail(t.output, 3000)}` });
            this.comment(c.id, `Regression: tests fail again (exit ${t.code}). Reopened; bug ${bug.key} filed.`, "system");
            this.update(c.id, { status: "ready", attempts: 0 }, { by: "system", reason: `regression, see ${bug.key}` });
            out.push(`${c.key} FAILED → reopened, bug ${bug.key}`);
        }
        return out.join("\n") || "No done cards with a test_cmd.";
    }
    // ── dispatch ──────────────────────────────────────────────────
    ready() {
        const all = this.list(); // only the active board is worked
        const done = new Set(this.listAll("done").map((c) => c.id)); // ...but a dependency may be finished on any board
        const now = Date.now();
        return all.filter((c) => c.status === "ready" && c.type !== "epic" && !this.active.has(c.id) && !((c.retry_after ?? 0) > now) && c.depends_on.every((d) => done.has(d)) && (isLocal(c) || this.canRunAgent(c.assignee, c.board)));
    }
    /** When the next card held back by a model API back-off may run (ms), or 0 when none is waiting. */
    nextRetry() { const now = Date.now(); return Math.min(...this.list("ready").map((c) => c.retry_after ?? 0).filter((t) => t > now), Infinity) === Infinity ? 0 : Math.min(...this.list("ready").map((c) => c.retry_after ?? 0).filter((t) => t > now)); }
    /** a card assigned to a swarm agent (config agents.<name>.swarm) is worked here, as that agent */
    isSwarmAgent(name) { const a = name ? (this.rt.cfg.data.agents ?? {})[name] : undefined; return !!a?.swarm && a.swarm.enabled !== false; }
    /** Agent is eligible to run on a board: either enabled in swarm OR configured cleanly & selected on board. */
    canRunAgent(name, boardId) {
        if (!name || name === "local" || name === "default")
            return false;
        if (this.isSwarmAgent(name))
            return true;
        const def = (this.rt.cfg.data.agents ?? {})[name];
        if (!def)
            return false;
        const bd = boardId ? this.boards.get(boardId) : this.boards.active();
        const explicitlySelected = !!bd?.agents?.includes(name);
        if (!explicitlySelected && def.swarm?.enabled === false)
            return false;
        const apiKeyEnv = def.model?.api_key_env ?? (!def.model?.base_url ? this.rt.cfg.data.model.api_key_env : undefined);
        return !apiKeyEnv || !!this.rt.cfg.secret(apiKeyEnv);
    }
    /** cards each agent is working now */
    activeByAgent() { const out = {}; for (const id of this.active) {
        const c = this.get(id);
        const a = c?.assignee && this.canRunAgent(c.assignee, c.board) ? c.assignee : "local";
        out[a] = (out[a] ?? 0) + 1;
    } return out; }
    /** Inventory of all agents & models with live busy/free status for board assignment UI and smart model-to-story routing. */
    availableAgentsForBoard(boardRef) {
        const bd = (boardRef ? this.boards.get(boardRef) : this.boards.active()) ?? this.boards.active();
        const selSet = new Set(bd.agents ?? []);
        const allCards = this.listAll().filter((c) => c.type !== "epic");
        const busyCounts = new Map();
        const queuedCounts = new Map();
        for (const c of allCards) {
            const a = c.assignee && c.assignee !== "local" ? c.assignee : "default";
            if (c.status === "running" || this.isActive(c.id))
                busyCounts.set(a, (busyCounts.get(a) ?? 0) + 1);
            else if (c.status === "ready")
                queuedCounts.set(a, (queuedCounts.get(a) ?? 0) + 1);
        }
        const tel = this.rt.telemetry?.snapshot?.();
        const list = [];
        const mainKeyEnv = this.rt.cfg.data.model.api_key_env;
        const mainHasKey = !mainKeyEnv || !!this.rt.cfg.secret(mainKeyEnv);
        const mainBusy = busyCounts.get("default") ?? 0;
        const mainQueued = queuedCounts.get("default") ?? 0;
        list.push({
            name: "default",
            model: this.rt.cfg.data.model.name,
            base_url: this.rt.cfg.data.model.base_url,
            strengths: ["general"],
            max_parallel: Math.max(1, this.cfg.workers),
            has_key: mainHasKey,
            enabled: true,
            busy_count: mainBusy,
            queued_count: mainQueued,
            free: mainHasKey && mainBusy === 0 && mainQueued === 0,
            selected: selSet.has("default"),
        });
        for (const [name, def] of Object.entries(this.rt.cfg.data.agents ?? {})) {
            const apiKeyEnv = def.model?.api_key_env ?? (!def.model?.base_url ? this.rt.cfg.data.model.api_key_env : undefined);
            const hasKey = !apiKeyEnv || !!this.rt.cfg.secret(apiKeyEnv);
            const enabled = def.swarm?.enabled !== false;
            const busy = busyCounts.get(name) ?? 0;
            const queued = queuedCounts.get(name) ?? 0;
            const model = def.model?.name ?? this.rt.cfg.data.model.name;
            const badTel = tel?.models?.find((m) => m.model === model && m.errors > m.outcalls_ok && m.outcalls >= 3);
            list.push({
                name,
                model,
                base_url: def.model?.base_url ?? this.rt.cfg.data.model.base_url,
                strengths: def.swarm?.strengths ?? ["general"],
                max_parallel: def.swarm?.max_parallel ?? 2,
                has_key: hasKey,
                enabled,
                busy_count: busy,
                queued_count: queued,
                free: hasKey && enabled && !badTel && busy === 0 && queued === 0,
                selected: selSet.has(name),
            });
        }
        return list;
    }
    /**
     * Smartly match models to user stories on a board based on selected board agents,
     * free/unassigned agent preference, story kind (ui/backend/ml/tests/docs/research),
     * model strengths, telemetry health, and balanced concurrency load.
     */
    allocateModelsForBoard(boardRef, opts = {}) {
        const bd = (boardRef ? this.boards.get(boardRef) : this.boards.active()) ?? this.boards.active();
        const inv = this.availableAgentsForBoard(bd.id);
        const freeNamed = inv.filter((a) => a.name !== "default" && a.free);
        const selectedNames = bd.agents ?? [];
        const wantFree = Boolean(opts.onlyFree || bd.use_free_agents);
        let pool = inv.filter((a) => {
            if (!a.has_key)
                return false;
            if (selectedNames.length && !wantFree)
                return selectedNames.includes(a.name);
            if (selectedNames.length && wantFree)
                return selectedNames.includes(a.name) || a.free;
            if (wantFree)
                return a.name !== "default" ? (a.enabled && (a.free || a.busy_count === 0)) : freeNamed.length === 0;
            return a.name !== "default" && a.enabled;
        });
        if (!pool.length && wantFree)
            pool = inv.filter((a) => a.has_key && a.busy_count === 0);
        if (!pool.length)
            pool = inv.filter((a) => a.name === "default");
        const tel = this.rt.telemetry?.snapshot?.();
        const scoreModelForKind = (modelName, kind) => {
            const m = modelName.toLowerCase();
            let bonus = 0;
            if (/coder|codestral|sonnet|claude|gpt-5|gpt-4|qwen3-coder/.test(m) && (kind === "backend" || kind === "ui" || kind === "tests"))
                bonus += 2.5;
            if (/nemotron|r1|thinking|ultra|reasoning|deepseek/.test(m) && (kind === "ml" || kind === "backend" || kind === "research"))
                bonus += 2.5;
            if (/:free|flash|mini|fast|nano|haiku|light/.test(m) && (kind === "tests" || kind === "docs" || kind === "general"))
                bonus += 2.0;
            const stats = tel?.models?.find((x) => x.model === modelName);
            if (stats) {
                if (stats.rate_limited > stats.outcalls_ok)
                    bonus -= 4.0;
                else if (stats.outcalls_ok > 0 && stats.errors === 0)
                    bonus += 0.5;
            }
            return bonus;
        };
        const virtualLoad = new Map(pool.map((a) => [a.name, a.busy_count + a.queued_count]));
        const assignedCount = new Map();
        const cards = this.list(undefined, bd.id).filter((c) => c.type !== "epic" && !this.isActive(c.id) && c.status !== "done" && c.status !== "running");
        const targetStatuses = opts.reassign ? new Set(["ready", "backlog", "blocked", "review"]) : new Set(["ready"]);
        const allowedSet = new Set(pool.map((a) => a.name));
        const assignments = [];
        for (const c of cards) {
            if (!targetStatuses.has(c.status))
                continue;
            const cur = c.assignee && c.assignee !== "local" ? c.assignee : "default";
            const curAllowed = allowedSet.has(cur) && c.assignee && c.assignee !== "local";
            if (!opts.reassign && curAllowed && !(opts.onlyFree && !curAllowed))
                continue;
            if (!opts.reassign && !opts.onlyFree && selectedNames.length === 0 && !bd.use_free_agents && c.assignee && c.assignee !== "local")
                continue;
            const kind = kindOf(c);
            const ranked = [...pool].sort((a, b) => {
                const sA = (a.strengths.includes(kind) ? 4 : a.strengths.includes("general") ? 1.5 : 0) +
                    scoreModelForKind(a.model, kind) +
                    (a.free && !(assignedCount.get(a.name) ?? 0) ? 3.5 : 0) -
                    ((virtualLoad.get(a.name) ?? 0) / Math.max(1, a.max_parallel)) * 2.5;
                const sB = (b.strengths.includes(kind) ? 4 : b.strengths.includes("general") ? 1.5 : 0) +
                    scoreModelForKind(b.model, kind) +
                    (b.free && !(assignedCount.get(b.name) ?? 0) ? 3.5 : 0) -
                    ((virtualLoad.get(b.name) ?? 0) / Math.max(1, b.max_parallel)) * 2.5;
                return sB - sA;
            });
            const chosen = ranked[0];
            if (!chosen)
                continue;
            const nextAssignee = chosen.name === "default" ? undefined : chosen.name;
            if (c.assignee !== nextAssignee) {
                this.update(c.id, { assignee: nextAssignee }, { by: "harness", reason: `model allocation: ${kind} → ${chosen.name} (${chosen.model})` });
            }
            virtualLoad.set(chosen.name, (virtualLoad.get(chosen.name) ?? 0) + 1);
            assignedCount.set(chosen.name, (assignedCount.get(chosen.name) ?? 0) + 1);
            assignments.push({ key: c.key ?? c.id, title: c.title, kind, assignee: chosen.name, model: chosen.model });
        }
        return {
            board_id: bd.id,
            board_name: bd.name,
            candidates: pool.map((a) => a.name),
            free_unassigned: freeNamed.map((a) => a.name),
            assignments,
        };
    }
    /** Hybrid mode: the keys of open cards assigned to an external worker, which the commit hook also accepts. */
    writeExternalKeys(gitDir) {
        try {
            writeFileSync(join(gitDir, "stitap-external"), this.list().filter((x) => !isLocal(x) && x.status !== "done" && x.key).map((x) => x.key).filter(Boolean).map((k) => `${k}\n`).join(""));
        }
        catch { /* best effort */ }
    }
    /** Put cards that were left running by a crash or power cut back on the queue. */
    /** `board`: only that board's cards (a swarm restarting must not re-queue the cards another swarm on the profile is running). */
    recover(board) {
        const out = [];
        for (const c of board ? this.list("running", board) : this.listAll("running")) {
            if (this.active.has(c.id) || c.type === "epic")
                continue; // an epic's status follows its stories
            // the attempt was cut short, it did not fail: it is not counted. A card that keeps getting interrupted (it may be what
            // crashes the worker) is blocked after INTERRUPT_LIMIT interruptions instead.
            const interrupts = (c.interrupts ?? 0) + 1;
            const tooMany = interrupts >= INTERRUPT_LIMIT;
            this.comment(c.id, `Interrupted by a restart or crash during attempt ${c.attempts}; that attempt is not counted (interruption ${interrupts} of ${INTERRUPT_LIMIT}). ${tooMany ? "Interrupted too often; blocked so a person can look." : "Re-queued; the next worker resumes from the commits and notes on this card."}`, "system");
            out.push(this.update(c.id, { status: tooMany ? "blocked" : "ready", attempts: Math.max(0, c.attempts - 1), interrupts }, { by: "system", reason: "interrupted" }));
            // a killed worker never ran endGit: its commit-key lock would refuse every other card's commit until the next run
            this.releaseLock(c);
        }
        return out;
    }
    /** Remove the commit-key lock when it holds this card's key. */
    releaseLock(c) {
        if (!c.key)
            return;
        try {
            const lock = join(this.cwdOf(c), ".git", "stitap-card");
            if (existsSync(lock) && readFileSync(lock, "utf8").trim() === c.key)
                rmSync(lock, { force: true });
        }
        catch { /* worktree or no repo: the next worker resets it */ }
    }
    /** "Stop" pressed by the user: no card is started until Resume/Dispatch. Survives a restart. */
    get paused() { return !!this.rt.db.getMeta("kanban_paused"); }
    setPaused(b) { this.rt.db.setMeta("kanban_paused", b); }
    stopped = new Set();
    /** Interrupt every running worker, put its card back on the queue (the attempt is not counted) and stop dispatching. */
    stopAll() {
        this.setPaused(true);
        const keys = [];
        for (const id of [...this.active]) {
            const c = this.get(id);
            if (!c)
                continue;
            this.stopped.add(id);
            keys.push(c.key ?? c.id);
            if (c.session_id)
                this.rt.interrupt(c.session_id, true);
        }
        return keys;
    }
    async tick() {
        if (!this.cfg.enabled || this.paused)
            return 0;
        // finished cards that ran in a worktree are merged first, so the next cards start from their work
        // only this process's board (the pinned or active one): two swarms on one profile never merge each other's cards
        for (const c of this.list("done").filter((x) => x.worktree))
            await this.mergeCardWorktree(c.id).catch((e) => log.warn(`kanban worktree merge ${c.key}: ${errMsg(e)}`));
        const bd = this.boards.active();
        if (!this.swarmManaged && (bd.agents?.length || bd.use_free_agents)) {
            try {
                this.allocateModelsForBoard(bd.id);
            }
            catch (e) {
                log.warn(`board model allocation: ${errMsg(e)}`);
            }
        }
        const extraBoardWorkers = (bd.agents?.length || bd.use_free_agents) ? Math.max(this.cfg.workers, this.availableAgentsForBoard(bd.id).filter((a) => bd.agents?.includes(a.name) || (bd.use_free_agents && a.free)).length) : this.cfg.workers;
        // swarm: at most kanban.workers cards at once (never more than 30), and each agent within its own max_parallel
        const total = Math.min(30, Math.max(1, extraBoardWorkers));
        let slots = Math.max(0, total - this.active.size);
        const busy = this.activeByAgent();
        const picked = [];
        for (const c of this.ready()) {
            if (slots <= 0)
                break;
            const agent = c.assignee && this.canRunAgent(c.assignee, c.board) ? c.assignee : "local";
            const cap = agent === "local" ? total : Number(this.rt.cfg.data.agents?.[agent]?.swarm?.max_parallel ?? 2);
            if ((busy[agent] ?? 0) >= cap)
                continue;
            busy[agent] = (busy[agent] ?? 0) + 1;
            slots--;
            picked.push(c);
        }
        for (const c of picked) {
            const w = this.work(c.id).catch((e) => log.warn(`kanban work ${c.key}: ${errMsg(e)}`));
            this.working.add(w);
            void w.finally(() => this.working.delete(w));
        }
        return picked.length;
    }
    /** Each attempt must try something different, and from the second one on it must look things up on the web. */
    attemptPlan(n, max) {
        const plans = [
            "Follow the specification line by line. Write the files, then run the definition-of-done command.",
            "Read the failure above (comments and previous result). Find the ROOT cause, do not patch the symptom. Use docs_lookup or web_search for any word or API you are unsure of, and read the result before you write code.",
            "Use a DIFFERENT approach from attempts 1 and 2. Work in the smallest steps: write ONE file, run the check, then the next. Search the web (web_search, then browser_navigate on an official page) for an example of exactly this task and follow its pattern.",
            "Search the web again, with different words than before (use the exact error text). Copy the structure of a working example from an official site (MDN, nodejs.org, w3.org, developer docs). Keep the code as plain as possible.",
            // not "rewrite from zero": on DineFlow US0456 that rewrote a working, shared server file, dropped its login routes and
            // made half the API hang. Keep what passes; replace only what fails.
            "LAST attempt. Run the check and list exactly which tests fail. Keep every part that already passes and every route, export and file other cards use; change only the smallest piece that makes a failing test fail, in the simplest possible way (a new small function or module beats rewriting a shared file). If you still cannot finish, add a comment (kanban action=comment) that says exactly what is missing and why, so a person can step in.",
        ];
        const i = Math.min(Math.max(n, 1), plans.length) - 1;
        return `ATTEMPT ${n} of ${max}. ${plans[i]}${n > 1 && this.cfg.worker_web !== false ? "\nBefore coding, run at least one web lookup (docs_lookup or web_search) and note in your report which page you used." : ""}`;
    }
    /** A spec too long to read in one go (a whole design book): the worker searches it instead. */
    specIsLarge(c) {
        try {
            return !!c.spec && statSync(join(this.cwdOf(c), c.spec)).size > 60_000;
        }
        catch {
            return false;
        }
    }
    /**
     * What earlier cards left for every later card: the project's shape, the checks that must keep passing, and the tools
     * already installed. It changes only when a card finishes, so it stays in the cached start of the prompt card to card.
     */
    /** The board's memory; built once from the cards already done when the board has none yet. */
    boardMemory(board) {
        const k = `kanban_memory:${board ?? "default"}`;
        const have = this.rt.db.getMeta(k);
        if (have)
            return have;
        const doneAt = (x) => [...(x.history ?? [])].reverse().find((h) => h.to === "done")?.at ?? 0;
        const mem = this.list("done", board).filter((x) => x.type !== "epic").sort((a, b) => doneAt(a) - doneAt(b))
            .reduce((m, x) => remember(m, x, doneAt(x) || Date.now()), { lessons: [], episodes: [] });
        this.rt.db.setMeta(k, mem);
        return mem;
    }
    projectNotes(c) {
        const cwd = this.cwdOf(c);
        const lines = [];
        const shape = projectShape(cwd);
        if (shape)
            lines.push(shape);
        const done = this.list("done", c.board).filter((d) => d.test_cmd && d.id !== c.id && d.type !== "epic");
        const checks = [...new Set(done.map((d) => d.test_cmd))];
        if (checks.length)
            lines.push(`Checks of finished cards (they must still pass after your change):\n${checks.slice(-12).map((t) => `- ${t}`).join("\n")}`);
        let pkg = {};
        try {
            pkg = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8"));
        }
        catch { /* none */ }
        const tools = Object.keys({ ...(pkg.devDependencies ?? {}), ...(pkg.dependencies ?? {}) }).sort();
        if (tools.length)
            lines.push(`npm packages already installed in the project (their commands work in checks by name): ${tools.join(", ")}.`);
        lines.push("`python` and `pip` work in checks and the terminal (they run python3 / pip3).");
        const mem = memoryBlock(this.boardMemory(c.board), readVault(cwd, c.spec));
        return `PROJECT NOTES (from the cards finished so far):\n${lines.join("\n")}${mem ? `\n\n${mem}` : ""}`;
    }
    /** the context window of the agent this card runs on: agents.<name>.model.context_window (a number, or `auto` = the
     * window the endpoint reported, capped by context_budget), else the main model's; 0 when unknown. Read from
     * agents.<name>.context_window before 2026-12-06, which no config sets, so the lean prompt never switched on. */
    agentWindow(c) {
        const a = c.assignee ? this.rt.cfg.data.agents?.[c.assignee] : undefined;
        const mc = { ...this.rt.cfg.data.model, ...(a?.model ?? {}) };
        const legacy = Number(a?.context_window ?? 0) || 0;
        if (legacy)
            return legacy;
        const budget = Number(mc.context_budget ?? 0) || 0;
        // auto and not probed yet (or the probe failed while the endpoint was overloaded): the owner's budget, as the provider uses
        const w = mc.context_window === "auto" ? knownContextLimit(mc.base_url, mc.name) || budget : Number(mc.context_window ?? 0) || 0;
        return w && budget ? Math.min(w, budget) : w;
    }
    buildPrompt(c, lean = false) {
        const deps = c.depends_on.map((d) => this.get(d)).filter(Boolean).map((d) => `- ${d.key ?? d.id} ${d.title}: ${(d.result ?? "").slice(0, 600)}`).join("\n");
        const parent = c.parent ? this.get(c.parent) : null;
        // the board owner's comments are pinned: always shown in full, first. Harness and worker comments: only the newest few,
        // each cut, or a card's long history of test output fills a 32k window (DineFlow US0462: 19.7k characters of comments)
        const line = (x, max) => `- [${x.id ?? ""}]${x.reply_to ? ` (reply to ${x.reply_to})` : ""} ${x.by}: ${x.text.length > max ? `${x.text.slice(0, Math.floor(max * 0.4))}\n  …\n${x.text.slice(-Math.floor(max * 0.6))}` : x.text}`;
        const owner = c.comments.filter((x) => x.by === "user");
        const rest = c.comments.filter((x) => x.by !== "user");
        const keep = lean ? 3 : Number(this.cfg.prompt_comments ?? 8);
        const shown = rest.slice(-keep);
        const pinned = owner.length ? `NOTES FROM THE BOARD OWNER (pinned — they override the card text where they differ):\n${owner.map((x) => line(x, 3000)).join("\n")}` : "";
        const thread = [rest.length > shown.length ? `(${rest.length - shown.length} older harness/worker comments not shown)` : "", ...shown.map((x) => line(x, lean ? 600 : 1500))].filter(Boolean).join("\n");
        const resumed = c.attempts > 1 || (c.commits?.length ?? 0) > 0;
        // the spec lines and already-built files this card needs, so the worker does not hunt for them (cfg kanban.card_facts)
        let facts = "", project = "";
        if (this.cfg.card_facts !== false) {
            try {
                facts = factsBlock(this.cwdOf(c), c.spec, cardWords(c), { shape: false });
            }
            catch { /* optional */ }
            try {
                project = this.projectNotes(c);
            }
            catch { /* optional */ }
        }
        const factsGiven = /^FACTS FROM THE SPEC/m.test(facts);
        // text that is the same for every card of this board goes FIRST: the model server keeps the longest shared start
        // of the previous prompt, so a new card re-reads only what differs (system prompt + tools + this block stay cached)
        const shared = [
            "BOARD RULES (the same for every card on this board):",
            "Stay on your card: its text, its specification file, the files it names and its comments are what you need. Do not read the design run's working files (.stitap/design/*/plan.json, outline.json, research.json, report.md, design logs; the source.md there is the spec) or other cards' work, and do not re-check work the comments say is finished — every file you read costs time. Write the files early, then run the definition of done.",
            this.cfg.worker_web === false ? "This board has no web tools: the facts you need are in the card, its comments and the project's own notes files; write from them. The rule \"look up exact versions, commands and APIs\" means: use the versions and commands the card or research.md gives. If one is not there after one search, it is not on this computer: do not search other folders for it. Use the version you know best, mark it TODO_VERIFY in the file, comment on the card, and go on." : "",
            c.spec ? `The specification is read-only for you. If it is wrong or unclear, comment on the card; never edit ${c.spec} or other docs/phase-*.md files.` : "",
            project,
        ].filter(Boolean).join("\n\n");
        const parts = [
            shared,
            "=== YOUR CARD ===",
            `Kanban card ${c.key ?? c.id} (${c.type ?? "task"}): ${c.title}`,
            parent ? `Epic: ${parent.key} ${parent.title}` : "",
            c.body,
            pinned,
            this.cfg.card_notebook === false ? "" : notebookBlock(this.cwdOf(c), c.key ?? c.id),
            lean ? "" : facts,
            lean ? "" : readyToolsBlock((c.reuse ?? []).map((r) => ({ cap: { id: r.id, kind: r.kind, name: r.id, summary: r.summary, keywords: [], source: r.id, how: r.how }, hits: r.hits }))),
            // the capability wiki: short pages on how to reuse the strongest matched modules (kanban.wiki: false turns it off)
            lean || this.cfg.wiki === false ? "" : wikiBlock(this.globalIndex(), (c.reuse ?? []).filter((r) => r.kind === "module").map((r) => ({ id: r.id, kind: "module", name: r.id, summary: r.summary, keywords: [], source: r.id.replace(/^(module|example):/, ""), how: r.how })), { cwd: this.cwdOf(c) }),
            (() => {
                if (this.cfg.reuse_required === "off")
                    return "";
                const min = Number(this.cfg.reuse_min_score ?? 18);
                const req = (c.reuse ?? []).filter((r) => r.kind === "module" && /^example:|^module:[^/]+\//.test(r.id) && r.score >= min && domainHits(r.hits).length >= 3 && /^copy /.test(r.how ?? "")).slice(0, 2);
                return req.length ? `REUSE REQUIRED: ${req.map((r) => r.id).join(" and ")} ${req.length === 1 ? "is" : "are"} tested code from an earlier project that covers this card. Start by reading ${req.length === 1 ? "it" : "them"}, then copy into this project and adapt (or import). The check fails if the card's files neither import nor copy ${req.length === 1 ? "it" : "them"}, unless a card file starts with \`NO REUSE: <reason>\`.` : "";
            })(),
            (() => { const d = this.doctor(c); return d.length ? `CARD DOCTOR (problems the harness found in this card — handle them first):\n${d.map((x) => `- ${x}`).join("\n")}` : ""; })(),
            c.spec ? (factsGiven ? `Specification file: ${c.spec}. The facts above are the parts of it this card needs. You may open or search it at most ${Number(this.cfg.spec_reads ?? 2)} times for this card, and only for something the card needs that is not above; after that the harness refuses further reads of it.` : this.specIsLarge(c) ? `Specification file: ${c.spec}. It is long: do not read all of it. Search it (search_files or grep) for the names and headings this card mentions, read those parts, and follow its file names, names and choices exactly.` : `Specification file: ${c.spec} (read it once before writing code; use the file names, names and structure it gives. Where it names nothing, such as export names, choose clear names yourself: do not search for them).`) : "",
            c.section ? `Your part of the spec: section "${c.section}". Do ONLY this section; other sections are separate cards.` : "",
            c.files?.length ? `Files this card must leave in place: ${c.files.join(", ")}${c.exports && Object.keys(c.exports).length ? `. Required exports: ${Object.entries(c.exports).map(([f, n]) => `${f} → ${n.join(", ")}`).join("; ")}` : ""}.` : "",
            c.acceptance?.length ? `Acceptance criteria:\n${c.acceptance.map((a) => `- ${a}`).join("\n")}` : "",
            (() => {
                if (!c.test_cmd || !this.writesOwnTests(c))
                    return "";
                const miss = missingCheckPaths(this.cwdOf(c), c.test_cmd);
                if (!miss.length)
                    return "";
                const ex = (p) => /\.[a-z]+$/.test(p) ? p : /pytest/.test(c.test_cmd) ? `${p.replace(/\/$/, "")}/test_${(c.files?.[0] ?? "card").replace(/.*\//, "").replace(/\.[a-z]+$/, "").replace(/[^a-z0-9]+/gi, "_").toLowerCase()}.py` : `${p.replace(/\/$/, "")}/${(c.key ?? "card").toLowerCase()}.test.mjs`;
                return `WHERE THE CHECK LOOKS: \`${c.test_cmd}\` runs ${miss.map((p) => `\`${p}\``).join(", ")}, which do${miss.length === 1 ? "es" : ""} not exist yet. Create ${miss.length === 1 ? "it" : "them"} exactly there — for example ${miss.map(ex).join(", ")}. Tests in any other folder (such as tests/) are NOT run by this check, so the card cannot pass with them.`;
            })(),
            c.test_cmd ? (this.writesOwnTests(c) ? `Definition of done: \`${c.test_cmd}\` must exit 0. This card writes those tests itself: make them check the acceptance criteria and test cases above with real assertions (no placeholders), then make the code pass them. Never weaken a test to make it pass, and never edit tests that belong to other cards.` : `Definition of done: \`${c.test_cmd}\` must exit 0. Run it yourself and fix your code until it does. The tests are provided: never write, edit or delete files under tests/.`) : "",
            c.key ? `Git: commit your work as you go; every commit message must start with "${c.key}" (for example "${c.key}: add cart view"). The card is NOT done while its files are uncommitted or no commit carries ${c.key}. If the work was already complete before this card, say so in a commit: git commit --allow-empty -m "${c.key}: already done by <KEY>".` : "",
            deps ? `Results of prerequisite cards:\n${deps}` : "",
            resumed ? `This is a resumed card (attempt ${c.attempts}). Do not start over: run "git log --oneline" and "git status", read the comments below and the previous result, and continue from where the work stopped.\nPrevious result:\n${(c.result ?? "(none)").slice(lean ? -1500 : -4000)}${c.commits?.length ? `\nCommits so far:\n${c.commits.map((x) => `- ${x.hash.slice(0, 8)} ${x.message}`).join("\n")}` : ""}` : "",
            thread ? `Comments:\n${thread}` : "",
            /INPUTS NEEDED FROM THE OWNER/.test(c.body ?? "") ? "Owner inputs: use the values this card or the spec already gives. A value you cannot find in one search is missing: do not keep searching. Write a clearly marked placeholder (TODO_OWNER: what is needed) or leave it out, comment on this card asking the owner for it, and finish the rest." : "",
            this.attemptPlan(c.attempts, this.cfg.max_attempts ?? 5),
            "Complete this card. Finish with a short report of what you did and the evidence (test output).",
        ];
        const text = parts.filter(Boolean).join("\n\n");
        // prompt budget: the card text may use at most kanban.prompt_share (default 0.3) of the agent's context window
        // (about 3.5 characters a token); over it, rebuild lean: no facts/wiki/ready-tools blocks, fewer and shorter comments
        const win = this.agentWindow(c);
        if (!lean && win && text.length / 3.5 > win * Number(this.cfg.prompt_share ?? 0.3)) {
            log.info(`kanban: ${c.key ?? c.id} prompt ~${Math.round(text.length / 3.5)} tokens is over the budget for a ${win}-token window; using the lean prompt`);
            return this.buildPrompt(c, true);
        }
        return text;
    }
    async work(ref) {
        let c = this.need(ref);
        if (c.type === "epic")
            return c;
        const missing = this.missingTestFiles(c);
        if (missing.length) {
            this.comment(c.id, `Not started: test file(s) missing: ${missing.join(", ")}. Copy the reference tests into the project first.`, "system");
            return this.update(c.id, { status: "blocked" }, { by: "system", reason: "test files missing" });
        }
        // the checks run tools through npx/npm but the project has no package.json: a setup card goes first, no attempt is spent
        const base = this.missingBase(c);
        if (base.length) {
            const b = this.baseCard(c, base);
            this.comment(c.id, `Not started: the project has no package.json, and this card's check runs ${base.join(", ")} through npx/npm. ${b.key ?? b.id} "${b.title}" sets the project up first; this card waits for it.`, "system");
            return this.update(c.id, { depends_on: [...new Set([...c.depends_on, b.id])] }, { by: "system", reason: "project base missing" });
        }
        // a done command the shell cannot even parse (a planner's unbalanced quotes) can never pass: block now, spend no attempts
        const bad = c.test_cmd ? badShell(c.test_cmd) : null;
        if (bad) {
            this.comment(c.id, `Not started: the definition-of-done command is not valid shell (${bad}). Fix the command on the card (kanban update ${c.key ?? c.id} --test "…") and set it back to ready.\nCommand: ${c.test_cmd}`, "system");
            return this.update(c.id, { status: "blocked" }, { by: "system", reason: "test command malformed" });
        }
        this.active.add(c.id);
        c = this.update(c.id, { status: "running", attempts: c.attempts + 1 }, { by: "worker" });
        // the shared app must start before a worker spends an attempt on it (a broken app makes every check fail). Checked after
        // the card is marked running: tick() does not await work(), and an await before the mark let it start too many cards
        const env = await this.readyCheck(c).catch(() => null);
        const waits = Number(c.env_waits ?? 0);
        if (env && !env.ok && !env.mine && waits < 3) {
            const sig = env.out.split("\n").find((l) => /error/i.test(l))?.slice(0, 160) ?? env.out.slice(-160);
            if (c.env_broken !== sig)
                this.comment(c.id, `Not started: the project's ready check fails (\`${env.cmd}\`), so every check would fail for reasons outside this card. Waiting 5 minutes; no attempt is spent.\n${tail(env.out, 600)}`, "system");
            this.active.delete(c.id);
            return this.update(c.id, { status: "ready", attempts: Math.max(0, c.attempts - 1), retry_after: Date.now() + 5 * 60_000, env_broken: sig, env_waits: waits + 1, env_wait_at: Date.now() }, { by: "system", reason: "app does not start" });
        }
        // still broken after 3 waits: start anyway (the card that broke it may be this one) with the error in front of the worker
        if (env && !env.ok)
            this.comment(c.id, `THE APP DOES NOT START (\`${env.cmd}\` fails). Fix this first, even if the file is not on your card — keep the fix to the lines named:\n${tail(env.out, 800)}`, "system");
        if (waits)
            this.update(c.id, { env_waits: 0, env_broken: undefined }, { by: "system" });
        this.comment(c.id, `Attempt ${c.attempts} of ${this.cfg.max_attempts ?? 5} started. ${this.attemptPlan(c.attempts, this.cfg.max_attempts ?? 5).replace(/^ATTEMPT \d+ of \d+\. /, "")}`, "system");
        try {
            if (this.cfg.worktrees && !c.worktree)
                await this.openCardWorktree(c);
            c = this.need(c.id);
            await this.beginGit(c);
            c = this.need(c.id);
            // the card's own check, run now: a slow model that cannot tell what is left keeps exploring instead of finishing
            const state = c.test_cmd || c.files?.length ? await this.stateNote(c) : "";
            c = await this.matchReuse(c).catch(() => this.need(c.id));
            const prompt = this.buildPrompt(c);
            // facts from the spec are in the prompt: the worker may still open the spec, but only a few times (cfg kanban.spec_reads)
            const specMeta = c.spec && /^FACTS FROM THE SPEC/m.test(prompt) ? { spec_file: resolve(this.cwdOf(c), c.spec), spec_read_budget: Number(this.cfg.spec_reads ?? 2) } : {};
            const r = await this.rt.runHeadless({ prompt: prompt + state, meta: { ...specMeta, ...(this.cfg.card_notebook === false ? {} : { card_notes: notesRel(c.key ?? c.id) }), ...(c.files?.length ? { card_files: c.files } : {}), ...(c.test_cmd ? { check_paths: checkPathsOf(this.cwdOf(c), c.test_cmd) } : {}), stall_minutes: Number(this.cfg.stall_minutes ?? 45) },
                ...(c.test_cmd || c.files?.length ? { probe: async () => { const q = await this.quickCheck(c.id); return q.done ? "DONE" : `${progressSignature(q.reason)} | work ${await workFingerprint(this.cwdOf(c))}`; } } : {}), inbox: (() => { let seen = Date.now(); return () => { const cur = this.get(c.id); const fresh = (cur?.comments ?? []).filter((x) => x.by === "user" && x.at > seen); if (fresh.length)
                    seen = Math.max(...fresh.map((x) => x.at)); return fresh.map((x) => x.text.slice(0, 3000)); }; })(), source: "kanban", title: `kanban: ${c.key ?? ""} ${c.title}`.trim(), goal: `${c.title}\n${c.body}`, cwd: this.cwdOf(c), onSession: (sid) => { c = this.update(c.id, { session_id: sid }, { by: "worker" }); if (c.assignee && this.canRunAgent(c.assignee, c.board)) {
                    try {
                        this.rt.applyAgent(sid, c.assignee);
                    }
                    catch (e) {
                        log.warn(`board agent ${c.assignee}: ${errMsg(e)}`);
                    }
                } }, ...(c.test_cmd || c.files?.length ? { check: () => this.quickCheck(c.id) } : {}), ...(c.tools?.length ? { tools: c.tools } : this.cfg.worker_web === false ? { tools: this.rt.tools.active(this.rt).filter((t) => t.toolset !== "web" && t.toolset !== "browser").map((t) => t.name) } : {}), approvalMode: this.rt.cfg.data.cron.approval_mode, maxMinutes: Number(this.cfg.attempt_minutes ?? 180), ...(this.cfg.worker_tier && this.cfg.worker_tier !== "auto" ? { tier: this.cfg.worker_tier } : {}), ...(c.kind && this.cfg.tier_by_kind?.[c.kind] ? { prefer: this.cfg.tier_by_kind[c.kind] } : {}) });
            c = this.update(c.id, { session_id: r.sessionId, result: r.final.slice(0, 8000) }, { by: "worker" });
            await this.endGit(c);
            if (this.stopped.delete(c.id)) {
                this.comment(c.id, `Stopped by the user during attempt ${c.attempts}. The attempt is not counted; Resume continues from the commits and notes on this card.`, "system");
                c = this.update(c.id, { status: "ready", attempts: Math.max(0, c.attempts - 1) }, { by: "system", reason: "stopped by user" });
                return c;
            }
            const judged = r.goal?.status === "done";
            if (c.test_cmd || c.files?.length || (c.exports && Object.keys(c.exports).length)) {
                // the tests and file checks, not the judge model, decide
                this.active.delete(c.id); // the worker is finished: a failed check must queue the card again, not leave it "running"
                const v = await this.complete(c.id, "worker");
                if (!v.passed)
                    this.comment(c.id, `Worker finished (judge: ${judged ? "done" : r.goal?.last_reason ?? "not done"}) but ${v.detail}.`, "worker");
                c = v.card;
            }
            else if (judged) {
                c = this.update(c.id, { status: c.review ? "review" : "done" }, { by: "worker", reason: "goal judged done" });
            }
            else {
                this.comment(c.id, `Worker stopped: ${r.goal?.last_reason ?? r.error ?? "not completed"}`, "worker");
                c = this.update(c.id, { status: "blocked" }, { by: "worker", reason: "goal not completed" });
            }
        }
        catch (e) {
            log.error(`kanban card ${c.id} failed: ${errMsg(e)}`);
            this.comment(c.id, `Worker error: ${errMsg(e)}`, "worker");
            c = this.update(c.id, { status: "blocked" }, { by: "worker", reason: "worker error" });
            await this.endGit(c).catch(() => undefined);
        }
        finally {
            this.active.delete(c.id);
            // background processes the worker started and never stopped (a test run left running for 85 minutes, GridSight US00114)
            try {
                const sid = this.get(c.id)?.session_id;
                const n = sid ? this.rt.processes.killSession(sid) : 0;
                if (n)
                    this.comment(c.id, `Stopped ${n} background process(es) this card's worker started and left running when the attempt ended.`, "system");
            }
            catch { /* best effort */ }
            // processes the worker left behind in this card's folder, now owned by launchd (hung test runs, servers)
            try {
                const gone = (await import("../tools/backends.js")).reapOrphans([this.cwdOf(c)]);
                if (gone.length)
                    this.comment(c.id, `Stopped ${gone.length} process(es) this card's worker left running in its folder (pids ${gone.join(", ")}): a test or server that never exits holds ports and memory. Make tests close what they start.`, "system");
            }
            catch { /* best effort */ }
        }
        if (c.status === "done" && c.worktree) {
            await this.mergeCardWorktree(c.id).catch((e) => log.warn(`kanban worktree merge: ${errMsg(e)}`));
            c = this.need(c.id);
        }
        await this.rt.deliver("log", `Kanban ${c.key ?? c.id} "${c.title}" → ${c.status}`).catch(() => undefined);
        return c;
    }
    /**
     * kanban.worktrees: the card's worker gets its own git worktree on branch kanban/<KEY>, so several workers never edit
     * the same checkout. Skipped (the card runs in the main checkout) when the checkout has uncommitted changes: the
     * worktree would not contain them, e.g. reference tests copied in but not committed.
     */
    async openCardWorktree(c) {
        const base = this.cwdOf({ ...c, worktree: undefined });
        if (!(await this.gitDir(base)))
            return;
        await stashRuntimeData(base, `before ${c.key ?? c.id} opens its worktree`);
        const dirty = (await run("git", ["status", "--porcelain", "--untracked-files=normal"], base)).out.split("\n").filter((l) => l && !l.includes(".stitap-worktrees") && !l.endsWith(".stitap-protected"));
        // Changes made by other cards still running in the main checkout are their work in progress, not a person's edits:
        // this card must not contain them, so it gets its own worktree anyway. Skipping here made every later card run in
        // the main checkout too (PortalForge 2026-12-08: from 12:38 on, up to five agents edited and committed in one checkout).
        const inMain = this.list("running").filter((o) => o.id !== c.id && o.type !== "epic" && !o.worktree && this.cwdOf({ ...o, worktree: undefined }) === base);
        if (dirty.length && inMain.length) {
            this.comment(c.id, `The main checkout has ${dirty.length} uncommitted change(s) from card(s) still running there (${inMain.map((o) => o.key ?? o.id).join(", ")}); this card works in its own worktree from the last commit and does not see them.`, "system");
        }
        else if (dirty.length) {
            this.comment(c.id, `Worktree skipped: the main checkout has ${dirty.length} uncommitted change(s) (${dirty.slice(0, 3).join(", ")}), which a worktree would not contain. Commit them to run cards in worktrees. This attempt runs in the main checkout.`, "system");
            return;
        }
        try {
            const w = await createWorktree(base, c.key ?? c.id, "kanban/");
            this.update(c.id, { worktree: { path: w.path, branch: w.branch, root: w.root, base: w.base, cwd: w.cwd } }, { by: "system" });
            this.comment(c.id, `Working in worktree ${w.path} on branch ${w.branch} (from ${w.base}); it is merged into ${w.base} when the card is done.`, "system");
        }
        catch (e) {
            this.comment(c.id, `Worktree not created (${errMsg(e)}); running in the main checkout.`, "system");
        }
    }
    /** Merge a done card's worktree branch into the branch it came from, then remove the worktree. Conflicts → review. */
    /** cards whose worktree merge is in progress: tick() and the worker's finish both merged US0058 at once (2026-12-07) */
    merging = new Set();
    async mergeCardWorktree(ref) {
        const id = this.need(ref).id;
        if (this.merging.has(id))
            return;
        this.merging.add(id);
        try {
            await this.mergeCardWorktreeNow(ref);
        }
        finally {
            this.merging.delete(id);
        }
    }
    async mergeCardWorktreeNow(ref) {
        const c = this.need(ref);
        const w = c.worktree;
        if (!w)
            return;
        let ch = await worktreeChanges(w);
        try {
            // the card is done (its checks passed in this worktree): work still uncommitted there is part of it — commit it under
            // the card's key instead of refusing the merge (GridSight US0015/US00613/US0082 sat in review on this)
            if (ch.dirty.length) {
                const cwd = w.path;
                await run("git", ["add", "-A"], cwd);
                const r = await run("git", ["commit", "-m", `${c.key ?? c.id}: commit work left in the worktree before merging`], cwd);
                if (r.code === 0)
                    this.comment(c.id, `Committed ${ch.dirty.length} change(s) left in the worktree before merging: ${ch.dirty.slice(0, 6).join(", ")}${ch.dirty.length > 6 ? " …" : ""}.`, "system");
                ch = await worktreeChanges(w);
            }
            if (ch.dirty.length)
                throw new Error(`the worktree has uncommitted changes: ${ch.dirty.slice(0, 5).join(", ")}`);
            const cur = (await run("git", ["rev-parse", "--abbrev-ref", "HEAD"], w.root)).out;
            if (cur !== w.base)
                throw new Error(`the main checkout is on ${cur}, not ${w.base}`);
            if (ch.ahead) {
                await stashRuntimeData(w.root, `before ${c.key ?? c.id} merges`);
                await mergeWorktree(w, `${c.key ?? c.id}: merge ${w.branch}`);
            }
            await removeWorktree(w, { deleteBranch: true, force: !ch.ahead });
            // done again even if a parallel merge attempt that lost the git lock had set it to review (GridSight US0058, 2026-12-07)
            this.update(c.id, { worktree: undefined, ...(this.get(c.id)?.status === "review" ? { status: "done" } : {}) }, { by: "system" });
            this.comment(c.id, ch.ahead ? `Merged ${ch.ahead} commit(s) from ${w.branch} into ${w.base}; worktree removed.` : "Worktree removed (no commits to merge).", "system");
            const pages = this.afterMerge.get(c.id);
            if (pages) {
                this.afterMerge.delete(c.id);
                pages();
            }
            await this.syncCommits(c.id).catch(() => 0);
        }
        catch (e) {
            // another git command (often a second merge of this same card) holds the lock: not the card's problem; it stays done
            // with its worktree and the next tick merges it (GridSight US0058 went to review on this, 2026-12-07)
            if (/index\.lock'?: File exists|Another git process seems to be running/.test(errMsg(e))) {
                log.warn(`kanban worktree merge ${c.key}: git busy, retried next tick`);
                return;
            }
            // "local changes … would be overwritten" is the MAIN checkout being dirty, not a conflict the card can fix: sending it
            // back to merge main cost GridSight US00210 an attempt (2026-12-07)
            const conflict = /CONFLICT \(|Merge conflict in|Automatic merge failed/.test(errMsg(e)) && !/would be overwritten by merge/.test(errMsg(e));
            const tries = (c.comments ?? []).filter((k) => /^Merge conflict with /.test(k.text)).length;
            if (conflict && tries < 2) {
                // another card changed the same file on the main branch: the worker can merge main into its branch, keep both
                // changes and pass its check again (GridSight US0082 and public/index.html). Twice at most, then a person.
                const files = [...errMsg(e).matchAll(/(?:Auto-merging|CONFLICT \([^)]*\): Merge conflict in) (\S+)/g)].map((m) => m[1]);
                this.comment(c.id, `Merge conflict with ${w.base}${files.length ? ` in ${[...new Set(files)].join(", ")}` : ""}: another card changed the same code. In your worktree run \`git merge ${w.base}\`, resolve the conflicts keeping BOTH changes (yours and theirs), commit as "${c.key}: merge ${w.base}", and make your check pass again.`, "system");
                this.update(c.id, { status: "ready" }, { by: "system", reason: "merge conflict: merge main and retry" });
                return;
            }
            this.comment(c.id, `Could not merge ${w.branch} into ${w.base}: ${errMsg(e)}. The worktree stays at ${w.path}; resolve it, then run /kanban merge ${c.key ?? c.id}`, "system");
            this.update(c.id, { status: "review" }, { by: "system", reason: "worktree merge failed" });
        }
    }
    // ── views ─────────────────────────────────────────────────────
    fmt(c) {
        return `${c.key ?? c.id} [${c.status}] ${c.type && c.type !== "task" ? `(${c.type}) ` : ""}${isLocal(c) ? "" : `@${c.assignee} `}p${c.priority} ${c.title}${c.depends_on.length ? ` (after ${c.depends_on.map((d) => this.get(d)?.key ?? d).join(",")})` : ""}`;
    }
    show(ref) {
        const c = this.get(ref);
        if (!c)
            return `no card ${ref}`;
        const lines = [this.fmt(c), c.parent ? `Epic: ${c.parent}` : "", c.links?.length ? `Links: ${c.links.join(", ")}` : "", c.spec ? `Spec: ${c.spec}` : "", c.test_cmd ? `Test: ${c.test_cmd}` : "",
            c.branch ? `Branch: ${c.branch}` : "", c.attempts ? `Attempts: ${c.attempts}` : "", "", c.body,
            c.acceptance?.length ? `\nAcceptance:\n${c.acceptance.map((a) => `- ${a}`).join("\n")}` : "",
            c.verification ? `\nVerification: ${c.verification.ok ? "PASS" : "FAIL"} (${c.verification.shots} screenshot(s)) — ${c.verification.report}` : "",
            c.test_result ? `\nLast test run: exit ${c.test_result.code} at ${new Date(c.test_result.at).toISOString()}\n${tail(c.test_result.output, 800)}` : "",
            `\nCommits:\n${(c.commits ?? []).map((x) => `- ${x.hash.slice(0, 8)} ${x.message}`).join("\n") || "(none)"}`,
            `\nHistory:\n${(c.history ?? []).map((h) => `- ${new Date(h.at).toISOString()} ${h.from ?? "∅"} → ${h.to} by ${h.by}${h.reason ? ` (${h.reason})` : ""}`).join("\n") || "(none)"}`,
            `\nComments:\n${c.comments.map((x) => `- ${x.id ? `[${x.id}] ` : ""}${x.reply_to ? `↳ ${x.reply_to} ` : ""}${x.by}: ${x.text}`).join("\n") || "(none)"}`,
            `\nResult:\n${c.result ?? "(none)"}`];
        return lines.filter((l, i) => l !== "" || i > 0).join("\n");
    }
    /** One line per board: name, progress, active/archived. */
    describeBoards() {
        const l = this.boards.list({ archived: "all" });
        return l.map((b) => `${b.active ? "▶" : " "} ${b.name}${b.archived ? " (archived)" : ""}${b.draft ? " (draft)" : ""} — ${b.done}/${b.cards} tickets done${b.project ? ` — project ${b.project}` : ""}${b.description ? ` — ${b.description}` : ""}`).join("\n") || "No boards.";
    }
    board() {
        const order = ["running", "ready", "blocked", "review", "backlog", "done"];
        const all = this.list();
        const act = this.boards.active(), proj = act.project ? ` (project ${act.project})` : "";
        if (!all.length)
            return `Board "${act.name}"${proj} is empty.`;
        return `Board: ${act.name}${proj}\n` + order.map((s) => { const l = all.filter((c) => c.status === s); return l.length ? `## ${s} (${l.length})\n${l.map((c) => `  ${this.fmt(c)}`).join("\n")}` : ""; }).filter(Boolean).join("\n");
    }
    report() {
        const all = this.list();
        const cnt = (s) => all.filter((c) => c.status === s && c.type !== "epic").length;
        const lines = [`Cards: ${all.filter((c) => c.type !== "epic").length} · done ${cnt("done")} · running ${cnt("running")} · ready ${cnt("ready")} · blocked ${cnt("blocked")} · review ${cnt("review")}`];
        for (const c of all.filter((x) => x.type !== "epic" && ["done", "blocked", "running"].includes(x.status))) {
            const t = c.test_result ? (c.test_result.code === 0 ? "tests pass" : `tests FAIL(${c.test_result.code})`) : "no tests run";
            lines.push(`${c.key ?? c.id} [${c.status}] ${c.title} — ${t} — commits: ${(c.commits ?? []).map((x) => x.hash.slice(0, 7)).join(" ") || "none"}`);
        }
        return lines.join("\n");
    }
}
export const kanbanTool = {
    name: "kanban", toolset: "kanban", tier: "standard",
    description: "Project tracker (a tool call, not a shell command). Keys: main features MF006, their stories US0061, bugs BG0061; cards have acceptance criteria, a test_cmd that must pass before done, threaded comments, history and linked commits. Actions: create, list, show, update (status done runs the tests first), comment (reply_to for threads), dispatch, resume (re-queue interrupted cards), link_commit, sync (find commits by key), test (run just the card's test_cmd), verify (full check: files+exports built, unit tests, pages load, screenshots saved, functional steps, earlier cards and pages not broken; evidence in .stitap/evidence/KEY), gentests (write tests/verify/<phase>.verify.test.mjs from the spec), regression (re-test done cards, reopen failures and file bugs), board, report, enrich (look up the technical words in the tickets on official sites and add short REFERENCE NOTES with links), import (ONLY when the user literally asks to import: turn a plan folder of phase-NN.md specs into epics and tasks without research; the tickets land in backlog as a draft for review). WRITING TICKETS BY HAND — EPIC FIRST: create the main feature (type=epic, gets an MF key), then each story with parent=that key (a story without one is refused). Story: 'As a <user>, I want <goal> so that <benefit>', one focus, small, independent (INVEST); acceptance 3–6 'Given …, when …, then …' criteria plus the files it builds; body: WHAT TO BUILD, FILES, NAMES, STEPS and TEST CASES (a normal and an edge case per function). DESIGN TO BOARD — the default whenever the user asks to plan, create, build or start a kanban/Jira board FROM design documents, a design folder, an idea or a spec (even a folder of phase-NN.md files): call design, not import, and do not read the documents yourself first. design (path = a design document: file, folder or URL; project = folder the work happens in: a NEW folder unless the user names one; board = a NEW board name unless the user names one) reads the document, researches it on the web (pages, PDFs, follow-up searches), downloads and judges free GitHub repos that already do the same, and builds a DRAFT board (main features MF010, their stories US0101 …, each story checked and flagged when it needs a person) whose tickets wait in backlog; it runs in the background, follow it with design_status, stop it with design_stop. approve (board, optional keys) asks the user in the chat and, only if they say Approve, moves the draft tickets to ready and makes the board active. Never approve or dispatch on your own after a design run: tell the user the draft is ready for review and stop. PROJECTS, FOLDERS AND BOARDS (create, show, update, delete for each): a PROJECT groups boards and named working folders (one ★ primary). projects lists them; project_new (project_name, folder_path = main folder, folder = its short name, default code); project_show; project_update (new_name, description); project_use switches to a project (opens its board; the workers serve the active board); project_archive / project_unarchive (with its boards); project_delete (confirm=true; boards kept unless delete_boards=true). folder_add (folder = short name like docs or api, folder_path, primary); folder_update (new_name, folder_path, primary); folder_remove (files on disk stay). A ticket runs in: its cwd, else its project folder (create/update with folder=docs), else its board's folder, else the project's primary folder. Boards: boards; board_show; board_new (name, description, project = folder, project_name); board_update (new_name, description, project = folder, project_name = move it into a project, \"\" takes it out); board_project; board_use; board_archive / board_unarchive; board_save / board_restore; board_clear removes every ticket of ONE board, board_delete removes the board too (both need confirm=true and save a snapshot that board_restore brings back). Tickets: create, list, show, update (also folder, cwd, parent), delete (confirm=true; an epic takes its tickets), move between boards. You CAN do all of these: when asked to create, change, clear, archive or delete a project, folder, board or ticket, do not refuse or touch git/files instead; for confirm=true actions call once without it, tell the user what will go, and call again with confirm=true once they agree (or already said so plainly). Files on disk are never deleted.",
    parameters: obj({
        action: enm(["create", "list", "show", "update", "comment", "dispatch", "resume", "link_commit", "sync", "test", "verify", "gentests", "regression", "board", "report", "import", "boards", "board_new", "board_project", "board_update", "board_show", "board_use", "board_rename", "board_archive", "board_unarchive", "board_clear", "board_delete", "board_save", "board_restore", "move", "link", "unlink", "enrich", "design", "design_status", "design_stop", "approve", "delete", "projects", "project_new", "project_show", "project_update", "project_use", "project_archive", "project_unarchive", "project_delete", "folder_add", "folder_update", "folder_remove"], "operation"),
        id: str("card id or key (MF006, US0061)"),
        title: str("card title"),
        body: str("details / acceptance criteria"),
        status: enm(["backlog", "ready", "running", "review", "blocked", "done"], "status"),
        priority: int("higher runs first"),
        depends_on: arr(str("card id or key"), "cards that must be done first"),
        review: bool("require human review before done"),
        text: str("comment text"),
        reply_to: str("comment id to reply to"),
        type: enm(["epic", "task", "bug"], "card type"),
        parent: str("create a story/bug: its main feature key (MF006); required"),
        acceptance: arr(str("criterion"), "acceptance criteria"),
        test_cmd: str("shell command that must exit 0 before the card can be done"),
        spec: str("path of the specification file for this card"),
        functional: arr({ type: "object", additionalProperties: true }, "browser steps (webtest step format) run during verify; use {{base}} in goto urls"),
        cwd: str("project directory the card is worked in"),
        hash: str("git commit hash"),
        message: str("commit message"),
        path: str("import: folder holding phase-NN.md files"),
        project: str("import/design: project folder the docs and tests are copied into and the cards run in; board_new/board_project: the board's project folder (\"\" in board_project removes it)"),
        tests: str("import: folder of reference tests to copy into <project>/tests"),
        board: str("import: name of the board to fill (created if missing, then made active); board_*: the board concerned (default: the active board)"),
        name: str("board_new / board_restore: the board's name"),
        new_name: str("board_rename: the new name"),
        to: str("move: destination board; link/unlink: the ticket to link to (any board, may not exist yet)"),
        link_type: str("link: relates to | blocks | is blocked by | duplicates | clones"),
        keys: arr(str("ticket key"), "move: tickets to move (an epic takes its tickets along)"),
        file: str("board_save / board_restore: a JSON file path (default: the harness home)"),
        confirm: bool("board_clear / board_delete / project_delete / delete: must be true. Boards are snapshotted first so it can be undone with board_restore"),
        project_name: str("project_*: the project (name or id; default: the active project); project_new: its name; board_new / board_update: the project the board belongs to (\"\" in board_update takes it out)"),
        description: str("project_new / project_update / board_new / board_update: description"),
        folder: str("folder_*: the working folder's short name (code, docs, api …); create/update: the project folder the ticket is worked in"),
        folder_path: str("project_new: the main folder; folder_add / folder_update: the folder on disk"),
        primary: bool("folder_add / folder_update: make it the project's main folder"),
        delete_boards: bool("project_delete: also delete the project's boards (snapshots first); default keeps them, unassigned"),
    }, ["action"]),
    async handler(a, ctx) {
        const K = ctx.rt.kanban;
        const by = "agent";
        // while a design run builds a board, a chat must not build a plan of its own next to it
        const dj = runningDesignJob(), chat = !["kanban", "subagent", "cron", "pipeline", "webhook"].includes(String(ctx.session?.source ?? ""));
        if (dj && chat && ["board_new", "create", "import", "approve", "dispatch", "resume"].includes(String(a.action)))
            return `Refused: design run ${dj.id} is still building the board from ${dj.source} (last step: ${dj.log[dj.log.length - 1]?.message ?? "starting"}). ${DESIGN_WAIT}`;
        const projRef = () => { const r = String(a.project_name ?? "").trim() || K.projects.active()?.id; if (!r)
            throw new Error("name the project (project_name); the active board is not in a project"); return r; };
        switch (a.action) {
            case "create": return `Created ${K.fmt(K.create({ title: String(a.title ?? "untitled"), body: a.body, priority: a.priority, depends_on: a.depends_on, status: a.status, review: a.review, type: a.type, parent: a.parent, acceptance: a.acceptance, test_cmd: a.test_cmd, spec: a.spec, cwd: a.cwd, functional: a.functional, folder: a.folder }))}`;
            case "list": {
                const l = K.list(a.status);
                return l.length ? l.map((c) => K.fmt(c)).join("\n") : "Board is empty.";
            }
            case "show": return K.show(a.id);
            case "update": {
                const patch = { ...(a.title ? { title: a.title } : {}), ...(a.body ? { body: a.body } : {}), ...(a.priority !== undefined ? { priority: a.priority } : {}), ...(a.depends_on ? { depends_on: a.depends_on.map((d) => K.get(d)?.id ?? d) } : {}),
                    ...(a.acceptance ? { acceptance: a.acceptance } : {}), ...(a.test_cmd ? { test_cmd: a.test_cmd } : {}), ...(a.spec ? { spec: a.spec } : {}), ...(a.type ? { type: a.type } : {}), ...(a.functional ? { functional: a.functional } : {}),
                    ...(a.folder !== undefined ? { folder: a.folder ? K.projects.checkFolder(K.get(a.id)?.board, a.folder) : undefined } : {}), ...(a.cwd !== undefined ? { cwd: a.cwd || undefined } : {}), ...(a.parent ? { parent: a.parent } : {}) };
                if (a.status === "done") {
                    // a chat cannot close a ticket on its word alone: something must show the work exists
                    const c = K.get(a.id);
                    if (!c)
                        return `no ticket ${a.id}`;
                    if (c.type !== "epic" && !c.test_cmd && !c.files?.length && !c.commits?.length) {
                        const why = `Not done: nothing shows the work is finished (no test_cmd, no files, no commits under ${c.key}). Add a test_cmd or the files it builds, or let a worker do it (dispatch); the user can close it on the board.`;
                        K.comment(c.id, why, "system");
                        return `${K.fmt(c)} — ${why}`;
                    }
                    const v = await K.complete(a.id, by);
                    return `${K.fmt(v.card)} — ${v.detail}`;
                }
                if (a.status)
                    patch.status = a.status;
                return K.fmt(K.update(a.id, patch, { by }));
            }
            case "comment": return K.fmt(K.comment(a.id, String(a.text ?? ""), by, a.reply_to));
            case "dispatch": {
                K.setPaused(false);
                const n = await K.tick();
                return `Dispatched ${n} card(s) to workers.`;
            }
            case "resume": {
                K.setPaused(false);
                const r = K.recover();
                const n = await K.tick();
                return `Re-queued ${r.length} interrupted card(s); dispatched ${n}.`;
            }
            case "link_commit": return K.fmt(K.linkCommit(a.id, { hash: String(a.hash ?? ""), message: a.message }));
            case "sync": return `Linked ${await K.syncCommits(a.id)} new commit(s).`;
            case "test": {
                const t = await K.runTests(a.id);
                return `exit ${t.code}\n${t.output}`;
            }
            case "verify": return (await K.verify(a.id)).markdown;
            case "gentests": return `Wrote ${K.genTests(a.id)}`;
            case "regression": return K.regression(a.id);
            case "board": return K.board();
            case "report": return K.report();
            case "import": {
                if (!a.path)
                    return "import needs path (folder with phase-NN.md files)";
                return importPlan(K, { planDir: String(a.path), projectDir: a.project, testsDir: a.tests, board: a.board });
            }
            case "design": {
                if (!a.path)
                    return "design needs path (the design document: a file, a folder or an http(s) URL) and project (the folder the work happens in)";
                const project = String(a.project ?? ctx.cwd);
                const job = startDesignJob(ctx.rt, { source: String(a.path), project, board: a.board });
                return `Started design run ${job.id}: reading ${job.source}, researching it on the web and planning stories for ${project}. The board it makes is a DRAFT: nothing runs until the user reviews and approves it. ${DESIGN_WAIT}`;
            }
            case "design_status": return describeJob(designJob(ctx.rt, a.id));
            case "design_stop": return stopDesignJob(a.id) ? "Stopping the design run." : "No design run is going.";
            case "approve": {
                // only the user approves a draft: the agent asks in the chat and waits; nobody watching means no approval
                const ab = K.boards.get(String(a.board ?? K.boards.active().name));
                if (!ab)
                    return `no board "${a.board}"`;
                const want = a.keys?.length ? new Set(a.keys.map((k) => k.toUpperCase())) : null;
                const waiting = K.list("backlog", ab.id).filter((c) => c.type !== "epic" && (!want || want.has((c.key ?? "").toUpperCase())));
                if (!waiting.length)
                    return `Nothing to approve on "${ab.name}" (no backlog tickets${a.keys?.length ? " with those keys" : ""}).`;
                const ans = typeof ctx.clarify === "function" ? await ctx.clarify(`Approve ${waiting.length} draft ticket(s) on "${ab.name}"? They move to ready and the workers can start them.`, ["Approve", "Not yet"]) : null;
                if (!ans || !/^\s*(approve|yes|y|ok|go)\b/i.test(ans))
                    return `Not approved: ${ans ? `the user answered "${ans}"` : "the user did not answer (or nobody is watching this chat)"}. The tickets stay in backlog for review. Do not ask again unless the user asks you to approve or run them; they can also approve on the board.`;
                const r = K.boards.approve(ab.id, { keys: a.keys });
                return r.approved.length ? `Approved ${r.approved.length} ticket(s) on "${r.board.name}" (${r.approved.slice(0, 12).join(", ")}${r.approved.length > 12 ? " …" : ""}); it is the active board now. Use kanban action=dispatch to start the workers.` : `Nothing to approve on "${r.board.name}" (no backlog tickets${a.keys?.length ? " with those keys" : ""}).`;
            }
            case "enrich": return describeEnrich(await enrichBoard(ctx.rt, { board: a.board, signal: ctx.signal, onProgress: ctx.progress }));
            case "boards": return K.describeBoards();
            case "delete": {
                const c = K.get(String(a.id ?? ""));
                if (!c)
                    return `no ticket ${a.id}`;
                if (K.isActive(c.id))
                    return `${c.key} is being worked on right now; stop the workers first`;
                const kids = c.type === "epic" ? K.listAll().filter((x) => x.parent === c.key) : [];
                if (a.confirm !== true)
                    return `This deletes ${c.key} "${c.title}"${kids.length ? ` and its ${kids.length} ticket(s)` : ""} for good (links and dependencies on it are removed). Call again with confirm=true.`;
                for (const k of kids)
                    K.removeCard(k.id);
                K.removeCard(c.id);
                return `Deleted ${c.key}${kids.length ? ` and ${kids.length} ticket(s) under it` : ""}.`;
            }
            case "projects": return K.projects.describe();
            case "project_new": {
                const p = K.projects.create(String(a.project_name ?? a.name ?? ""), { description: a.description ?? a.body, folders: a.folder_path ? [{ name: a.folder || "code", path: a.folder_path }] : [], boards: a.board ? [a.board] : [] });
                return `Created project "${p.name}"${p.folders.length ? ` (folder ${p.folders[0].name} = ${p.folders[0].path})` : ""}. project_use opens its board (one is made if it has none); folder_add adds more folders.`;
            }
            case "project_show": {
                const p = a.project_name ? K.projects.need(String(a.project_name)) : K.projects.active();
                return p ? K.projects.show(p.id) : "The active board is not in a project. projects lists them.";
            }
            case "project_update": {
                const p = K.projects.update(projRef(), { name: a.new_name, description: a.description });
                return `Updated project "${p.name}".`;
            }
            case "project_use": {
                const r = K.projects.use(String(a.project_name ?? a.name ?? ""));
                return `Active project: "${r.project.name}", board "${r.board.name}". Its tickets run in ${K.projects.primary(r.project)?.path ?? "the board's folder"}.`;
            }
            case "project_archive": return `Archived project "${K.projects.archive(projRef()).name}" and its boards (hidden; workers ignore them). Active board now: "${K.boards.active().name}".`;
            case "project_unarchive": return `Unarchived project "${K.projects.unarchive(projRef()).name}" and the boards it had archived.`;
            case "project_delete": {
                const p = K.projects.need(projRef());
                if (a.confirm !== true)
                    return `This deletes project "${p.name}"${a.delete_boards ? " AND its boards (each snapshotted first)" : "; its boards stay, without a project"}. Files on disk are not touched. Call again with confirm=true.`;
                const r = K.projects.delete(p.id, { deleteBoards: !!a.delete_boards });
                return `Deleted project "${p.name}". ${a.delete_boards ? `Deleted boards: ${r.boards.join(", ") || "none"}. Snapshots: ${r.snapshots.join(", ") || "none"}` : `Its boards (${r.boards.join(", ") || "none"}) are kept without a project.`}`;
            }
            case "folder_add": {
                const p = K.projects.addFolder(projRef(), { name: String(a.folder ?? ""), path: String(a.folder_path ?? a.path ?? ""), primary: !!a.primary, note: a.description });
                return `"${p.name}" folders: ${p.folders.map((f) => `${f.primary ? "★" : ""}${f.name}=${f.path}`).join(", ")}`;
            }
            case "folder_update": {
                const p = K.projects.updateFolder(projRef(), String(a.folder ?? ""), { path: a.folder_path, new_name: a.new_name, primary: a.primary, note: a.description });
                return `"${p.name}" folders: ${p.folders.map((f) => `${f.primary ? "★" : ""}${f.name}=${f.path}`).join(", ")}`;
            }
            case "folder_remove": {
                const p = K.projects.removeFolder(projRef(), String(a.folder ?? ""));
                return `Removed folder ${a.folder} from "${p.name}" (nothing on disk was deleted).`;
            }
            case "board_update": {
                const b = K.boards.update(String(a.board ?? K.boards.active().name), { name: a.new_name, description: a.description, project: a.project, project_id: a.project_name });
                return K.boards.show(b.id);
            }
            case "board_show": return K.boards.show(String(a.board ?? K.boards.active().name));
            case "board_new": {
                const b0 = K.boards.create(String(a.name ?? a.board ?? ""), a.description ?? a.body, a.project);
                const b = a.project_name ? K.projects.attach(b0.id, String(a.project_name)) : b0;
                K.boards.use(b.id);
                return `Created board "${b.name}"${b.project ? ` for project ${b.project}` : ""} and made it active. Import or create tickets now.`;
            }
            case "board_project": {
                if (a.project === undefined)
                    return "board_project needs project (a folder, or \"\" to remove it)";
                const b = K.boards.setProject(String(a.board ?? K.boards.active().name), String(a.project));
                return b.project ? `"${b.name}" now works in ${b.project}${existsSync(b.project) ? "" : " (the folder does not exist yet)"}` : `"${b.name}" has no project folder now`;
            }
            case "board_use": return `Active board: "${K.boards.use(String(a.board ?? a.name ?? "")).name}"`;
            case "board_rename": return `Renamed to "${K.boards.rename(String(a.board ?? ""), String(a.new_name ?? "")).name}"`;
            case "board_archive": return `Archived "${K.boards.archive(String(a.board ?? K.boards.active().name)).name}" (hidden, workers ignore it; its tickets stay linkable). Active board now: "${K.boards.active().name}"`;
            case "board_unarchive": return `Unarchived "${K.boards.unarchive(String(a.board ?? "")).name}"`;
            case "board_save": return `Saved to ${K.boards.save(String(a.board ?? K.boards.active().name), a.file)}`;
            case "board_restore": return `Restored as board "${K.boards.restore(String(a.file ?? ""), a.name).name}" (not active yet: board_use to open it)`;
            case "board_clear": {
                if (a.confirm !== true)
                    return `This removes every ticket of "${a.board ?? K.boards.active().name}". A snapshot is saved first. Call again with confirm=true to proceed.`;
                const r = K.boards.clear(String(a.board ?? K.boards.active().name));
                return `Removed ${r.removed} ticket(s). Snapshot: ${r.snapshot} (board_restore file=… to undo).`;
            }
            case "board_delete": {
                if (a.confirm !== true)
                    return `This deletes the board "${a.board}" and its tickets (snapshot first). Call again with confirm=true.`;
                const r = K.boards.delete(String(a.board ?? ""));
                return `Deleted the board; removed ${r.removed} ticket(s). Snapshot: ${r.snapshot}`;
            }
            case "move": return `Moved ${K.boards.move(a.keys ?? (a.id ? [a.id] : []), String(a.to ?? ""))} ticket(s) to "${K.boards.get(String(a.to))?.name}".`;
            case "link": {
                const r = K.boards.link(String(a.id ?? ""), String(a.link_type ?? "relates to"), String(a.to ?? ""));
                return `${K.get(a.id)?.key} ${r.type} ${r.key}${r.pending ? " (that ticket does not exist yet; the link activates when it is created)" : ""}`;
            }
            case "unlink": return `Removed ${K.boards.unlink(String(a.id ?? ""), String(a.to ?? ""), a.link_type)} link(s).`;
            default: return `unknown action ${a.action}`;
        }
    },
};
/**
 * Stop orphaned processes left in the project folder before a check runs. A demo server a worker started with `&`
 * (DineFlow US0462, 2026-12-05) kept port 4620, so US0461's check, run as a regression check for every later card,
 * failed for a reason that had nothing to do with the card. A check starts from a clean machine instead.
 */
function clearLeftovers(cwd) {
    try {
        reapOrphans([cwd]);
    }
    catch { /* best effort */ }
}
/**
 * Words that say where code sits (public/, a server, a plain module, an entry file), not what it does. A copy-from
 * match made of these alone is not "the same ground": GridSight's frontend card was told to vendor DineFlow's
 * menu-photos screen on public, plain, modul, serv, entry, server, and the vendored screen then failed the screen check.
 */
const STRUCTURE_WORDS = new Set(["public", "plain", "modul", "serv", "server", "entry", "html", "css", "js", "mjs", "ts", "file", "page", "app", "api",
    "rout", "test", "src", "index", "script", "static", "browser", "client", "node", "json", "data", "build", "setup", "frontend", "backend",
    "compon", "component", "folder", "structur", "endpoint", "http", "request", "respons", "handler", "util", "helper", "lib", "librar", "core"]);
/** The distinct, domain-specific words of a match: structure words dropped, and a word that starts another (serv/server) counted once. */
export function domainHits(hits) {
    const ws = [...new Set(hits.map((h) => h.toLowerCase()))].filter((h) => h.length >= 3 && !STRUCTURE_WORDS.has(h) && !STRUCTURE_WORDS.has(h.replace(/e?s?$/, "")));
    return ws.filter((w) => !ws.some((o) => o !== w && o.length < w.length && w.startsWith(o)));
}
/**
 * A hard reuse demand needs a shared word that names the module itself (its file or folder): "grid", "comment" for
 * gridsight/public/js/grid-comments.mjs. Words that only sit in its body or summary (start, stop, thread, poll, load …)
 * made PortalForge US0313 (a llama.cpp server manager) "REUSE MISSING" GridSight's cell comments module and block with
 * 12/12 tests passing (2026-12-08). The soft READY TOOLS hint still lists such matches.
 */
export function namesSubject(id, hits, title = "", summary = "") {
    // the file's own name only: a project or folder name (process-experts, gridsight) is not what the module is about
    const base = id.replace(/^(module|example):/, "").replace(/.*\//, "").replace(/\.\w+$/, "");
    const name = capWords(base, { short: true }).filter((w) => w.length >= 3 && !STRUCTURE_WORDS.has(w));
    const meets = (a, b) => a === b || (a.length >= 4 && b.startsWith(a)) || (b.length >= 4 && a.startsWith(b));
    const dom = domainHits(hits);
    const named = dom.filter((h) => name.some((n) => meets(h, n)));
    // two words of its file name ("grid" + "comment"); or two words that both the module (file name or summary) and the card's
    // title are about: "order", "updat" for notify.ts "Order updates on free channels" and the card "Order updates"
    // (one is chance: "health" joined a Traccar check_server.py to a llama.cpp server card)
    const core = title ? capWords(title, { short: true }) : [];
    const about = [...name, ...capWords(summary)];
    return named.length >= 2 || dom.filter((h) => about.some((n) => meets(h, n)) && core.some((t) => meets(h, t))).length >= 2;
}
/** Files a running app or its tests rewrite: SQLite databases and their journals. */
export const RUNTIME_DATA = /\.(db|sqlite3?|db-wal|db-shm|db-journal|sqlite-wal|sqlite-shm|sqlite3-journal)$/;
/**
 * A tracked SQLite file that the server or tests rewrote is not work: it made the main checkout "dirty", so worktrees
 * were skipped (GridSight US0031 then built straight in main) and every merge into main failed with "your local changes
 * to data/gridsight.db would be overwritten" (GridSight US0022, US00210, 2026-12-07). Stash those files (recoverable with
 * `git stash list`) and nothing else; returns the files stashed.
 */
export async function stashRuntimeData(root, why) {
    const st = await run("git", ["diff", "--name-only", "HEAD"], root);
    if (st.code !== 0)
        return [];
    const files = st.out.split("\n").map((f) => f.trim()).filter((f) => RUNTIME_DATA.test(f));
    if (!files.length)
        return [];
    const r = await run("git", ["-c", "user.name=stitaP", "-c", "user.email=harness@example.invalid", "stash", "push", "-m", `harness: runtime data ${why}`, "--", ...files], root);
    return r.code === 0 ? files : [];
}

import { afterEdit, parseError } from "./afteredit.js";
import { execFile } from "node:child_process";
import { runningDesignJob, DESIGN_WAIT } from "../kanban/design.js";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { GENERATED_MEDIA } from "../util/media.js";
import { dirname, extname, isAbsolute, join, relative } from "node:path";
import { promisify } from "node:util";
import { blockedReason, protectedReason, resolvePath } from "../safety/paths.js";
import { obj, str, int, bool, enm, arr } from "./types.js";
const execFileP = promisify(execFile);
const SKIP_DIRS = new Set(["node_modules", ".git", ".hg", ".svn", "dist", "build", ".venv", "venv", "__pycache__", ".next", "target", ".cache", ".idea", ".turbo", "coverage"]);
const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"]);
const SENSITIVE_WRITE = /(^|[\\/])(\.env(\.[^\\/]*)?|\.bashrc|\.zshrc|\.profile|\.bash_profile|authorized_keys|config\.yaml)$/;
function guard(ctx, p, write) {
    const abs = resolvePath(ctx.cwd, p);
    const why = blockedReason(abs, ctx.rt.cfg.data.security.blocked_paths, write) ?? (write ? protectedReason(abs, ctx.rt.cfg.data.security.protected_paths) : null);
    if (why)
        throw new Error(why);
    return abs;
}
/** A leading "/" dropped from an absolute path ("Users/me/proj/x.js") would create a nested copy of the whole path inside the project. */
export function badPathError(raw, abs) {
    const p = String(raw ?? "").replace(/^\.\//, "");
    if (isAbsolute(p) || !/^(Users|home|private|var|tmp|opt|etc|usr|Volumes)\//.test(p))
        return null;
    if (existsSync(abs))
        return null; // the project really has such a folder
    return `the path "${raw}" looks like an absolute path with its leading "/" dropped; writing it would create a nested "${p.split("/")[0]}/" folder inside the project. Use "/${p}" or a path relative to the project (for example the part after the project folder name).`;
}
const TEST_FILE = /(^|\/)(tests?|__tests__)\/|\.(test|spec)\.[cm]?[jt]sx?$/;
/** A test that cannot fail is not a test: the story would be marked done on nothing. */
export function vacuousTestError(rel, text) {
    if (!TEST_FILE.test(rel) || !/\.[cm]?[jt]sx?$/.test(rel))
        return null;
    const trivial = /\bassert(?:\.ok)?\(\s*(true|1|"[^"]*"|'[^']*')\s*[,)]|\bassert\.(?:equal|strictEqual|deepEqual)\(\s*(true|1)\s*,\s*\2\s*[,)]|\bexpect\(\s*true\s*\)\.(?:toBe|toEqual)\(\s*true\s*\)|\.(?:skip|todo)\(/;
    if (trivial.test(text))
        return `${rel} contains a placeholder test (assert.ok(true), expect(true).toBe(true), test.skip or test.todo). Write real tests that call the code under test and check its actual results; a test that cannot fail does not count.`;
    // only a real test file: named *.test.* / *.spec.*, or one that imports a test framework and calls test()/it() at the start of
    // a line. A shared helper under tests/ (DineFlow tests/e2e/harness.mjs: "wait for it (max 10 s)" in a comment) has no
    // assertions by design and was refused twice.
    const named = /\.(test|spec)\.[cm]?[jt]sx?$/.test(rel);
    const framework = /from\s+["'](node:test|vitest|@jest\/globals|mocha)["']|require\(\s*["'](node:test|vitest|mocha)["']\s*\)/.test(text);
    const calls = /^\s*(test|it)(\.only)?\s*\(/m.test(text);
    if ((named || framework) && calls && !/\b(assert|expect|should)\b/.test(text))
        return `${rel} defines tests but has no assertion (assert / expect). Add checks of the real behaviour.`;
    return null;
}
/** While the kanban board has open stories, the chat does not build the project by hand: the workers do, with tests and commits. */
export function boardOwnsError(ctx, abs) {
    const src = ctx.session.source;
    if (["kanban", "subagent", "cron", "pipeline", "api", "webhook"].includes(src))
        return null;
    const dj = runningDesignJob();
    if (dj && (abs === dj.project || abs.startsWith(dj.project.replace(/\/$/, "") + "/")))
        return `a design run is building the kanban board for ${dj.project} right now; nothing in that folder is written from chat. ${DESIGN_WAIT}`;
    const k = ctx.rt.cfg.data.kanban;
    if (!k.enabled || k.guard_chat_writes === false)
        return null;
    let open;
    try {
        open = ctx.rt.kanban.list().filter((c) => c.type !== "epic" && c.status !== "done");
    }
    catch {
        return null;
    }
    if (!open.length)
        return null;
    const root = ctx.rt.kanban.cwdOf(open[0]);
    if (!root || !(abs === root || abs.startsWith(root.replace(/\/$/, "") + "/")))
        return null;
    return `the kanban board has ${open.length} open story(ies) for this project, so the board is the plan: do not write project files from chat. Run \`kanban action=list\` and then \`kanban action=dispatch\` (or resume) so a worker builds the next story with tests and a commit. To change what a story asks for, edit the story with kanban action=update. (Set kanban.guard_chat_writes=false to allow chat edits.)`;
}
const SPEC_DOC = /(^|\/)docs\/(?:phase-\d+|00-[\w-]+)\.md$/;
/** A kanban worker builds what the spec says; it never rewrites the spec to match what it built. */
export function specOwnsError(ctx, abs) {
    if (!["kanban", "subagent"].includes(ctx.session.source))
        return null;
    let specs = [];
    try {
        specs = ctx.rt.kanban.listAll().filter((c) => c.spec).map((c) => join(ctx.rt.kanban.cwdOf(c), c.spec));
    }
    catch { /* no board */ }
    if (!SPEC_DOC.test(abs) && !specs.includes(abs))
        return null;
    return `${relative(ctx.cwd, abs) || abs} is the specification. Workers do not edit it: build the code to match it. If the spec is wrong or unclear, add a comment on your ticket (kanban action=comment) saying what and why, and leave the spec unchanged.`;
}
const PLACEHOLDER = /\[REDACTED[^\]]*\]/g;
const countPlaceholders = (t) => (t.match(PLACEHOLDER) ?? []).length;
/** "[REDACTED]" is how hidden secrets are displayed, never real code: writing it back corrupts the file. */
export function placeholderError(before, after) {
    return countPlaceholders(after) > countPlaceholders(before)
        ? "content contains \"[REDACTED]\", a display placeholder for a hidden value, not code. Write the real expression (re-read the file or the spec), or read the value from an environment variable."
        : null;
}
const wholeReads = new Map();
/** Numbered outline of a large file: its declarations, routes, tests and headings (what a model needs to pick a range). */
export function fileOutline(rel, lines, n) {
    const re = /^\s*(export\s|async\s+function|function\s|class\s|interface\s|type\s+\w+\s*=|(const|let|var)\s+[\w$]+\s*=\s*(async\s*)?(\(|function)|(add|register|route|get|post|put|patch|delete|app\.\w+|router\.\w+)\(\s*['"`/]|describe\(|test\(|it\(|def\s|#{1,3}\s|\/\/\s*-{2,})/;
    const picked = [];
    lines.forEach((l, i) => { if (re.test(l) && picked.length < 160)
        picked.push(`${String(i + 1).padStart(5)}| ${l.trim().slice(0, 140)}`); });
    return `${rel} (${lines.length} lines) — OUTLINE ONLY: this is your ${n}th whole read of this file in this session, and it changes between reads, so the full text is not sent again.\n` +
        `Read only the lines you need: read_file with offset and limit (for example offset=${Math.max(1, Number(picked[1]?.trim().split("|")[0] ?? 1))} limit=60), or search_files for a name. Write the line numbers you will need into your card notebook.\n` +
        `(reread=true sends the whole file anyway.)\n${picked.join("\n")}`;
}
/** Overwriting most of an existing file is how earlier work gets lost (a page replaced by an empty shell). */
export function shrinkError(before, after, rel, canForce) {
    const was = before.split("\n").length, now = after.split("\n").length;
    if (was < 20)
        return null;
    // same length but rewritten: how many of the old file's lines survive (DineFlow US0459, 2026-12-06: a 669-line routes
    // file rewritten as 633 lines passed the length check, lost the waiter route adapter, and stopped the server for all)
    const kept = (() => {
        const pool = new Map();
        for (const l of after.split("\n")) {
            const k = l.trim();
            if (k)
                pool.set(k, (pool.get(k) ?? 0) + 1);
        }
        let total = 0, hit = 0;
        for (const l of before.split("\n")) {
            const k = l.trim();
            if (!k)
                continue;
            total++;
            const n = pool.get(k) ?? 0;
            if (n > 0) {
                hit++;
                pool.set(k, n - 1);
            }
        }
        return total ? hit / total : 1;
    })();
    if (now >= was * 0.5 && (was < 40 || kept >= 0.6))
        return null;
    const what = now < was * 0.5 ? `with ${now} lines, dropping most of the existing file` : `with a rewrite that keeps only ${Math.round(kept * 100)}% of its ${was} lines`;
    return `this would replace ${rel} (${was} lines) ${what}. Change existing files with patch (small edits that leave the rest as it is), or add with append=true.` +
        (canForce ? " If you really mean to replace the whole file, call write_file again with replace_whole=true." : " Unattended runs can't replace whole files; use patch.");
}
function isBinary(buf) {
    const n = Math.min(buf.length, 8000);
    for (let i = 0; i < n; i++)
        if (buf[i] === 0)
            return true;
    return false;
}
/** Last read of each file part per session, to answer a re-read of an unchanged file without resending it. */
const lastReads = new Map();
/** The earlier result is still in the conversation (not archived by compression)? */
function stillInContext(ctx, callId) {
    try {
        return ctx.rt.db.getMessages(ctx.session.id).some((m) => m.role === "tool" && m.tool_call_id === callId);
    }
    catch {
        return false;
    }
}
export const readFileTool = {
    name: "read_file", toolset: "files", tier: "slm", parallelSafe: true,
    description: "Read a text file with line numbers. Use offset/limit to page through large files. For images use vision_analyze.",
    parameters: obj({ path: str("File path (relative to cwd or absolute)"), offset: int("1-based line to start from (default 1)"), limit: int("Max lines to return (default 400)"), reread: bool("Send the file again even if it is unchanged since your last read") }, ["path"]),
    async handler(a, ctx) {
        const abs = guard(ctx, a.path, false);
        if (!existsSync(abs))
            return `error: file not found: ${abs}`;
        const st = statSync(abs);
        if (st.isDirectory())
            return `error: ${abs} is a directory — use list_dir`;
        if (IMAGE_EXT.has(extname(abs).toLowerCase()))
            return `${abs} is an image (${st.size} bytes). Use vision_analyze to look at it.`;
        if (st.size > 20 * 1024 * 1024)
            return `error: file is ${(st.size / 1e6).toFixed(1)} MB — too large to read; use search_files or terminal (head/tail).`;
        const buf = readFileSync(abs);
        if (isBinary(buf))
            return `${abs} is a binary file (${st.size} bytes); not shown.`;
        const lines = buf.toString("utf8").split(/\r?\n/);
        const offset = Math.max(1, Number(a.offset) || 1);
        const limit = Math.max(1, Math.min(Number(a.limit) || 400, 2000));
        const key = `${ctx.session.id}|${abs}|${offset}|${limit}`, prev = lastReads.get(key);
        if (prev && a.reread !== true && prev.mtimeMs === st.mtimeMs && prev.size === st.size && stillInContext(ctx, prev.callId)) {
            return `${relative(ctx.cwd, abs) || abs} is unchanged since you last read it (${lines.length} lines): use that earlier read_file result. (reread=true sends it again.)`;
        }
        // a large file read from the top again and again (each patch changes it, so the "unchanged" answer above never
        // applies): from the 4th whole read in a session, send its outline with line numbers instead of the text, so the model
        // reads only the part it needs (DineFlow US0459, 2026-12-06: a 669-line routes file read 160 times in two hours on a
        // 32k window — every read pushed the previous one out)
        const countKey = `${ctx.session.id}|${abs}`;
        if (lines.length > 300 && !a.offset && !a.limit && a.reread !== true) {
            const n = (wholeReads.get(countKey) ?? 0) + 1;
            wholeReads.set(countKey, n);
            if (wholeReads.size > 5000)
                wholeReads.delete(wholeReads.keys().next().value);
            if (n > 3)
                return fileOutline(relative(ctx.cwd, abs) || abs, lines, n);
        }
        lastReads.delete(key);
        lastReads.set(key, { mtimeMs: st.mtimeMs, size: st.size, callId: ctx.toolCallId });
        if (lastReads.size > 5000)
            lastReads.delete(lastReads.keys().next().value);
        let slice = lines.slice(offset - 1, offset - 1 + limit);
        const w = String(offset + slice.length).length;
        const fmt = (l, i) => `${String(offset + i).padStart(w)}| ${l.length > 2000 ? l.slice(0, 2000) + " …[line truncated]" : l}`;
        // Page on whole lines within the model's tool-output budget, so a small model gets the first part of
        // the file plus an exact "continue at offset=N" instead of a middle-truncated blob it cannot see.
        const budget = (ctx.maxOutputChars ?? Infinity) - 200;
        if (Number.isFinite(budget)) {
            let used = 0, n = 0;
            while (n < slice.length && used + fmt(slice[n], n).length + 1 <= budget) {
                used += fmt(slice[n], n).length + 1;
                n++;
            }
            slice = slice.slice(0, Math.max(1, n));
        }
        const body = slice.map(fmt).join("\n");
        const more = offset - 1 + slice.length < lines.length ? `\n… ${lines.length - (offset - 1 + slice.length)} more lines — NOT shown yet. Call read_file again with offset=${offset + slice.length} to read them.` : "";
        return `${relative(ctx.cwd, abs) || abs} (${lines.length} lines)\n${body}${more}`;
    },
};
export const writeFileTool = {
    name: "write_file", toolset: "files", tier: "slm",
    description: "Create or overwrite a file with the given content (parent directories are created). For small changes to existing files prefer patch. For long files (over ~150 lines) write the first part, then add the rest in further calls with append=true.",
    parameters: obj({ path: str("File path"), content: str("File content (the whole file, or the next part when append=true)"), append: { type: "boolean", description: "Add content to the end of the file instead of replacing it" }, replace_whole: { type: "boolean", description: "Confirm replacing most of an existing file (only after being told to)" } }, ["path", "content"]),
    async handler(a, ctx) {
        const abs = guard(ctx, a.path, true);
        const guardMsg = badPathError(a.path, abs) ?? specOwnsError(ctx, abs) ?? boardOwnsError(ctx, abs);
        if (guardMsg)
            throw new Error(guardMsg);
        // write_file writes text; a video, image, audio file, PDF or archive written this way is a fake (DineFlow US0462)
        if (GENERATED_MEDIA.test(String(a.path)))
            throw new Error(`${a.path} is a binary file (video, image, audio, PDF or archive). write_file cannot make it: write the script or command that produces it, run that with terminal, then check the result (for a video: ffprobe).`);
        {
            const before = existsSync(abs) && statSync(abs).isFile() ? readFileSync(abs, "utf8") : "";
            const content = String(a.content ?? "");
            const append = a.append === true || a.append === "true";
            const bad = placeholderError(before, append ? before + content : content) ??
                (append || a.replace_whole === true && ctx.session.source !== "pipeline" && !(ctx.session.source === "kanban" && before.split("\n").length > 150) ? null : shrinkError(before, content, relative(ctx.cwd, abs) || abs, ctx.session.source !== "pipeline" && !(ctx.session.source === "kanban" && before.split("\n").length > 150)));
            if (bad)
                throw new Error(bad);
            const vac = vacuousTestError(relative(ctx.cwd, abs), append ? before + content : content);
            if (vac)
                throw new Error(vac);
        }
        if (SENSITIVE_WRITE.test(abs) && existsSync(abs)) {
            const ok = await ctx.requestApproval({ tool: "write_file", command: `write ${abs}`, reason: "overwriting a sensitive configuration file" });
            if (!ok)
                return "BLOCKED: not approved.";
        }
        ctx.rt.checkpoints.take(ctx.rt.checkpointRoot(ctx.session.id, abs, ctx.cwd), `before write_file ${relative(ctx.cwd, abs)}`, abs);
        mkdirSync(dirname(abs), { recursive: true });
        const content = String(a.content ?? "");
        const existed = existsSync(abs);
        const rel = relative(ctx.cwd, abs) || abs;
        if (a.append === true || a.append === "true") {
            appendFileSync(abs, content);
            const total = readFileSync(abs, "utf8");
            return `Appended ${content.split("\n").length} lines to ${rel} (now ${total.split("\n").length} lines, ${Buffer.byteLength(total)} bytes)`;
        }
        if (existed && !(a.append === true || a.append === "true")) {
            const pe = breaksParse(readFileSync(abs, "utf8"), content, abs, ctx);
            if (pe)
                throw new Error(pe);
        }
        writeFileSync(abs, content);
        return `${existed ? "Overwrote" : "Created"} ${rel} (${content.split("\n").length} lines, ${Buffer.byteLength(content)} bytes)${await afterEditNote(abs, ctx)}`;
    },
};
/**
 * An edit that turns a JS/TS file that parsed into one that does not is refused (nothing is written). DineFlow 2026-12-06:
 * nemotron added a second `import { registerRiderRoutes }` to src/server/routes/index.ts twice; the project has no tsc, so
 * the edit got no feedback, the server stopped starting, and every card on the shared checkout failed for hours.
 * agent.refuse_parse_errors: false turns this off.
 */
export function breaksParse(before, after, abs, ctx) {
    if (ctx?.rt?.cfg?.data?.agent?.refuse_parse_errors === false)
        return null;
    const rel = relative(ctx?.cwd ?? "", abs) || abs;
    const now = parseError(after, abs);
    if (!now || parseError(before, abs))
        return null;
    return `this edit would break ${rel} so it no longer parses — ${now.replace(abs, rel)}. No changes were written. Fix the edit (e.g. do not add an import or a declaration that already exists; read the lines around it first) and try again.`;
}
/** Format + compiler feedback after an edit (agent.format_after_edit, agent.diagnostics_after_edit). */
async function afterEditNote(abs, ctx) {
    const a = (ctx.rt?.cfg?.data?.agent ?? {});
    if (a.diagnostics_after_edit === false && !a.format_after_edit)
        return "";
    return afterEdit(abs, ctx.cwd, { format: !!a.format_after_edit, diagnostics: a.diagnostics_after_edit !== false });
}
function normLine(l) { return l.replace(/\s+/g, " ").trim(); }
/** Exact replace; otherwise whitespace-insensitive line-block match. */
export function applyEdit(text, oldS, newS, replaceAll) {
    if (oldS === "")
        throw new Error("old_string is empty; use write_file to create files");
    const exact = text.split(oldS).length - 1;
    if (exact === 1 || (exact > 1 && replaceAll))
        return { text: text.split(oldS).join(newS), count: exact, fuzzy: false };
    if (exact > 1)
        throw new Error(`old_string matches ${exact} places; include more surrounding context or set replace_all=true`);
    const eol = text.includes("\r\n") ? "\r\n" : "\n";
    const lines = text.split(/\r?\n/);
    const want = oldS.replace(/\r\n/g, "\n").replace(/^\n+|\n+$/g, "").split("\n").map(normLine);
    const hits = [];
    for (let i = 0; i + want.length <= lines.length; i++) {
        let ok = true;
        for (let j = 0; j < want.length; j++)
            if (normLine(lines[i + j]) !== want[j]) {
                ok = false;
                break;
            }
        if (ok)
            hits.push(i);
    }
    if (!hits.length)
        throw new Error("old_string not found (even ignoring whitespace). Re-read the file and copy the exact text.");
    if (hits.length > 1 && !replaceAll)
        throw new Error(`old_string matches ${hits.length} places (ignoring whitespace); add context or set replace_all=true`);
    // keep the file's indentation for the first line when the model dropped it
    const indent = /^\s*/.exec(lines[hits[0]])[0];
    const newLines = newS.replace(/\r\n/g, "\n").split("\n");
    const fixed = /^\s/.test(newLines[0]) || !indent ? newLines : newLines.map((l, k) => (k === 0 || l.trim() ? indent + l : l));
    for (const h of [...hits].reverse())
        lines.splice(h, want.length, ...fixed);
    return { text: lines.join(eol), count: hits.length, fuzzy: true };
}
/** Where old_string most likely was meant to match: the file's lines nearest to it, numbered, to copy from. */
export function closestBlock(text, oldS) {
    const want = oldS.split("\n").map(normLine).filter(Boolean);
    if (!want.length)
        return "";
    const lines = text.split(/\r?\n/);
    const words = (l) => new Set(l.toLowerCase().match(/[a-z0-9_$.#-]{2,}/g) ?? []);
    const target = want.map(words);
    const sim = (a, b) => { if (!a.size || !b.size)
        return 0; let n = 0; for (const w of a)
        if (b.has(w))
            n++; return n / Math.max(a.size, b.size); };
    let best = -1, bestScore = 0;
    for (let i = 0; i < lines.length; i++) {
        let sc = 0;
        for (let j = 0; j < want.length && i + j < lines.length; j++)
            sc += sim(words(lines[i + j]), target[j]);
        if (sc > bestScore) {
            bestScore = sc;
            best = i;
        }
    }
    if (best < 0 || bestScore / want.length < 0.3)
        return "";
    const from = Math.max(0, best - 2), to = Math.min(lines.length, best + want.length + 2);
    return `\nClosest text in the file (lines ${from + 1}-${to}); copy old_string exactly from here:\n` +
        lines.slice(from, to).map((l, k) => `${String(from + k + 1).padStart(5)}  ${l}`).join("\n");
}
export const patchTool = {
    name: "patch", toolset: "files", tier: "slm",
    description: "Edit a file by replacing old_string with new_string (old_string must match uniquely; whitespace differences are tolerated). Use `edits` for several replacements in one call.",
    parameters: obj({
        path: str("File path"),
        old_string: str("Exact existing text to replace (include enough context to be unique)"),
        new_string: str("Replacement text"),
        replace_all: bool("Replace every occurrence"),
        edits: arr(obj({ old_string: str("text to find"), new_string: str("replacement"), replace_all: bool("all occurrences") }, ["old_string", "new_string"]), "Multiple edits applied in order"),
    }, ["path"]),
    async handler(a, ctx) {
        const abs = guard(ctx, a.path, true);
        const guardMsg = badPathError(a.path, abs) ?? specOwnsError(ctx, abs) ?? boardOwnsError(ctx, abs);
        if (guardMsg)
            return `error: ${guardMsg}`;
        if (!existsSync(abs))
            return `error: file not found: ${abs} (use write_file to create it)`;
        const edits = Array.isArray(a.edits) && a.edits.length ? a.edits : [{ old_string: a.old_string, new_string: a.new_string ?? "", replace_all: a.replace_all }];
        let text = readFileSync(abs, "utf8");
        const notes = [];
        for (const [i, e] of edits.entries()) {
            try {
                const r = applyEdit(text, String(e.old_string ?? ""), String(e.new_string ?? ""), !!e.replace_all);
                text = r.text;
                notes.push(`edit ${i + 1}: ${r.count} replacement(s)${r.fuzzy ? " (whitespace-tolerant match)" : ""}`);
            }
            catch (err) {
                const hint = /not found/.test(err.message) ? closestBlock(text, String(e.old_string ?? "")) : "";
                return `error in edit ${i + 1}: ${err.message}. No changes were written.${hint}`;
            }
        }
        const bad = placeholderError(readFileSync(abs, "utf8"), text);
        if (bad)
            return `error: ${bad} No changes were written.`;
        const vac = vacuousTestError(relative(ctx.cwd, abs), text);
        if (vac)
            return `error: ${vac} No changes were written.`;
        const pe = breaksParse(readFileSync(abs, "utf8"), text, abs, ctx);
        if (pe)
            return `error: ${pe}`;
        ctx.rt.checkpoints.take(ctx.rt.checkpointRoot(ctx.session.id, abs, ctx.cwd), `before patch ${relative(ctx.cwd, abs)}`, abs);
        writeFileSync(abs, text);
        return `Patched ${relative(ctx.cwd, abs) || abs}: ${notes.join("; ")}${await afterEditNote(abs, ctx)}`;
    },
};
let rgAvailable = null;
async function hasRg() {
    if (rgAvailable === null) {
        try {
            await execFileP("rg", ["--version"]);
            rgAvailable = true;
        }
        catch {
            rgAvailable = false;
        }
    }
    return rgAvailable;
}
function globToRe(g) {
    const re = g.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*\/?/g, "§§").replace(/\*/g, "[^/\\\\]*").replace(/\?/g, ".").replace(/§§/g, ".*");
    return new RegExp(`(^|[/\\\\])${re}$`, "i");
}
function walk(root, onFile, max = 200_000) {
    let n = 0;
    const stack = [root];
    while (stack.length) {
        const d = stack.pop();
        let entries = [];
        try {
            entries = readdirSync(d, { withFileTypes: true });
        }
        catch {
            continue;
        }
        for (const e of entries) {
            if (e.name.startsWith(".") && e.name !== "." && SKIP_DIRS.has(e.name))
                continue;
            const p = join(d, e.name);
            if (e.isDirectory()) {
                if (!SKIP_DIRS.has(e.name))
                    stack.push(p);
            }
            else if (e.isFile()) {
                if (onFile(p) === false || ++n > max)
                    return;
            }
        }
    }
}
export const searchFilesTool = {
    name: "search_files", toolset: "files", tier: "slm", parallelSafe: true,
    description: "Search file contents with a regex (mode=content), or find files by name glob (mode=files). Skips node_modules/.git/build dirs. Uses ripgrep when installed.",
    parameters: obj({
        pattern: str("Regex for content search, or glob like '*.py' for mode=files"),
        path: str("Directory or file to search (default cwd)"),
        glob: str("Only search files matching this glob, e.g. '*.ts'"),
        mode: enm(["content", "files", "count"], "content (default) | files | count"),
        case_insensitive: bool("Ignore case"),
        max_results: int("Max results (default 100)"),
    }, ["pattern"]),
    async handler(a, ctx) {
        const root = guard(ctx, a.path || ".", false);
        const max = Math.min(Number(a.max_results) || 100, 1000);
        const mode = a.mode ?? "content";
        if (mode === "files") {
            const re = globToRe(a.pattern.includes("*") || a.pattern.includes("?") ? a.pattern : `*${a.pattern}*`);
            const out = [];
            walk(root, (p) => { if (re.test(p))
                out.push(relative(ctx.cwd, p)); return out.length < max; });
            return out.length ? out.join("\n") : "no matching files";
        }
        if (await hasRg()) {
            const args = ["--no-heading", "--line-number", "--color", "never", "--max-columns", "300", "--max-columns-preview"];
            if (a.case_insensitive)
                args.push("-i");
            if (a.glob)
                args.push("--glob", a.glob);
            if (mode === "count")
                args.push("--count");
            args.push("-e", a.pattern, root);
            try {
                const { stdout } = await execFileP("rg", args, { maxBuffer: 32 * 1024 * 1024, cwd: ctx.cwd });
                const lines = stdout.split("\n").filter(Boolean).map((l) => l.startsWith(root) ? relative(ctx.cwd, l.slice(0, l.indexOf(":", root.length))) + l.slice(l.indexOf(":", root.length)) : l);
                return lines.slice(0, max).join("\n") + (lines.length > max ? `\n… ${lines.length - max} more matches` : "");
            }
            catch (e) {
                if (e.code === 1)
                    return "no matches";
                if (e.code === 2 && e.stderr)
                    return `search error: ${String(e.stderr).slice(0, 300)}`;
            }
        }
        let re;
        try {
            re = new RegExp(a.pattern, a.case_insensitive ? "i" : "");
        }
        catch (e) {
            return `invalid regex: ${e.message}`;
        }
        const gre = a.glob ? globToRe(a.glob) : null;
        const out = [];
        const counts = [];
        walk(statSync(root).isFile() ? root : root, (p) => {
            if (gre && !gre.test(p))
                return;
            let buf;
            try {
                const st = statSync(p);
                if (st.size > 5_000_000)
                    return;
                buf = readFileSync(p);
            }
            catch {
                return;
            }
            if (isBinary(buf))
                return;
            const lines = buf.toString("utf8").split(/\r?\n/);
            let c = 0;
            for (let i = 0; i < lines.length; i++) {
                if (re.test(lines[i])) {
                    c++;
                    if (mode === "content")
                        out.push(`${relative(ctx.cwd, p)}:${i + 1}:${lines[i].slice(0, 300)}`);
                }
                if (out.length >= max)
                    return false;
            }
            if (mode === "count" && c)
                counts.push(`${relative(ctx.cwd, p)}:${c}`);
        });
        const res = mode === "count" ? counts : out;
        return res.length ? res.join("\n") : "no matches";
    },
};
export const listDirTool = {
    name: "list_dir", toolset: "files", tier: "standard", parallelSafe: true,
    description: "List a directory as a tree (default depth 2), skipping node_modules/.git/build folders.",
    parameters: obj({ path: str("Directory (default cwd)"), depth: int("Depth 1-4 (default 2)") }),
    async handler(a, ctx) {
        const root = guard(ctx, a.path || ".", false);
        if (!existsSync(root))
            return `error: not found: ${root}`;
        const depth = Math.min(Math.max(Number(a.depth) || 2, 1), 4);
        const out = [root];
        let count = 0;
        const rec = (d, lvl, prefix) => {
            let entries = [];
            try {
                entries = readdirSync(d, { withFileTypes: true }).sort((x, y) => Number(y.isDirectory()) - Number(x.isDirectory()) || x.name.localeCompare(y.name));
            }
            catch {
                return;
            }
            for (const e of entries) {
                if (++count > 400) {
                    out.push(`${prefix}… (truncated)`);
                    return;
                }
                if (e.isDirectory()) {
                    out.push(`${prefix}${e.name}/${SKIP_DIRS.has(e.name) ? " (skipped)" : ""}`);
                    if (!SKIP_DIRS.has(e.name) && lvl < depth)
                        rec(join(d, e.name), lvl + 1, prefix + "  ");
                }
                else {
                    let size = "";
                    try {
                        const s = statSync(join(d, e.name)).size;
                        size = s > 1024 ? ` (${(s / 1024).toFixed(0)} KB)` : ` (${s} B)`;
                    }
                    catch { /* ignore */ }
                    out.push(`${prefix}${e.name}${size}`);
                }
            }
        };
        rec(root, 1, "  ");
        return out.join("\n");
    },
};

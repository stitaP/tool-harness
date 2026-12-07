/**
 * After an edit (write_file / patch): format the file if the project has a formatter, then report the compiler's errors
 * for that file right in the tool result. A slow local model otherwise learns about a type error or a syntax slip only
 * when it runs the check in a separate step — minutes per round trip — so feeding diagnostics back saves whole steps
 * (OpenCode does the same with language servers). Everything runs with the project's own tools; nothing is downloaded.
 *
 *  - TypeScript: the project's tsc (`tsc --noEmit -p <nearest tsconfig>`), errors filtered to the edited file
 *  - JavaScript: `node --check`;  Python: `python3 -m py_compile`;  JSON: parsed
 *  - formatters (agent.format_after_edit): prettier / biome from node_modules, ruff or black for Python, gofmt for Go,
 *    otherwise `eslint --fix` when the project has an eslint config
 */
import { execFile, spawnSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join, relative, resolve, extname } from "node:path";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { onPath, childEnv } from "./backends.js";
const run = promisify(execFile);
const TS = new Set([".ts", ".tsx", ".mts", ".cts"]);
const JS = new Set([".js", ".mjs", ".cjs"]);
const MAX_LINES = 12;
/** Nearest ancestor of `file` (up to `root`) holding `name`. */
function nearest(file, root, name) {
    const top = resolve(root);
    for (let d = dirname(resolve(file));; d = dirname(d)) {
        if (existsSync(join(d, name)))
            return d;
        if (d === top || dirname(d) === d || !d.startsWith(top))
            return undefined;
    }
}
/** A project-local binary (node_modules/.bin, nearest first) or one on PATH. */
function bin(name, file, root) {
    const top = resolve(root);
    for (let d = dirname(resolve(file));; d = dirname(d)) {
        const b = join(d, "node_modules", ".bin", name);
        if (existsSync(b))
            return b;
        if (d === top || dirname(d) === d || !d.startsWith(top))
            break;
    }
    return onPath(name, childEnv().PATH ?? "");
}
async function tryRun(cmd, args, cwd, ms = 60_000) {
    try {
        const r = await run(cmd, args, { cwd, timeout: ms, maxBuffer: 8 * 1024 * 1024, env: { ...childEnv(), NO_COLOR: "1", FORCE_COLOR: "0" } });
        return { ok: true, out: `${r.stdout}${r.stderr}` };
    }
    catch (e) {
        return { ok: false, out: `${e.stdout ?? ""}${e.stderr ?? ""}${e.killed ? "\n(timed out)" : ""}` };
    }
}
/** Format the file with the first formatter the project has; the formatter's name, or "" when none ran. */
export async function formatFile(abs, root) {
    const ext = extname(abs).toLowerCase();
    const cwd = nearest(abs, root, "package.json") ?? resolve(root);
    if ([...TS, ...JS, ".json", ".css", ".scss", ".html", ".md", ".yaml", ".yml", ".jsx"].includes(ext)) {
        const prettier = bin("prettier", abs, root);
        if (prettier && (await tryRun(prettier, ["--write", "--log-level", "warn", abs], cwd)).ok)
            return "prettier";
        const biome = bin("biome", abs, root);
        if (biome && (await tryRun(biome, ["format", "--write", abs], cwd)).ok)
            return "biome";
        const eslint = [...TS, ...JS, ".jsx"].includes(ext) ? bin("eslint", abs, root) : undefined;
        const hasCfg = ["eslint.config.js", "eslint.config.mjs", "eslint.config.cjs", ".eslintrc.json", ".eslintrc.js", ".eslintrc.cjs"].some((f) => nearest(abs, root, f));
        if (eslint && hasCfg) {
            await tryRun(eslint, ["--fix", abs], cwd);
            return "eslint --fix";
        }
    }
    if (ext === ".py") {
        const ruff = bin("ruff", abs, root);
        if (ruff && (await tryRun(ruff, ["format", abs], cwd)).ok)
            return "ruff";
        const black = bin("black", abs, root);
        if (black && (await tryRun(black, ["-q", abs], cwd)).ok)
            return "black";
    }
    if (ext === ".go") {
        const g = bin("gofmt", abs, root);
        if (g && (await tryRun(g, ["-w", abs], cwd)).ok)
            return "gofmt";
    }
    return "";
}
/** Compiler/syntax errors in the file, as short lines (empty when it compiles, or when no checker applies). */
/**
 * tsc's TS2835 says "Did you mean './x.js'?", but in a project that imports .ts files directly (allowImportingTsExtensions,
 * run by Node's type stripping) a .js path fails at run time. Say the right extension instead.
 */
function tsHint(line, proj) {
    if (!/TS2835/.test(line))
        return line;
    let cfg = "";
    try {
        cfg = readFileSync(proj.endsWith(".json") ? proj : join(proj, "tsconfig.json"), "utf8");
    }
    catch {
        return line;
    }
    if (!/"allowImportingTsExtensions"\s*:\s*true/.test(cfg))
        return line;
    return line.replace(/Did you mean '([^']+)\.js'\?/, "Use '$1.ts': this project imports .ts files directly (allowImportingTsExtensions); a .js path fails when Node runs the file.");
}
export async function diagnose(abs, root) {
    const ext = extname(abs).toLowerCase();
    const rel = relative(resolve(root), abs) || abs;
    if (TS.has(ext)) {
        const proj = nearest(abs, root, "tsconfig.json");
        const tsc = bin("tsc", abs, root);
        // no tsc: the project runs .ts through Node's type stripping (DineFlow). Check that Node can still parse the file;
        // without this an edit that broke the file (a duplicate import) got no feedback at all and stopped the server for every card
        if (!proj || !tsc) {
            const e = parseError(readFileSync(abs, "utf8"), abs);
            return { checker: "node (types stripped)", errors: e ? [e.replace(abs, rel)] : [] };
        }
        const r = await tryRun(tsc, ["--noEmit", "--pretty", "false", "-p", proj], proj, 90_000);
        if (r.ok)
            return { checker: "tsc", errors: [] };
        const mine = r.out.split("\n").filter((l) => /error TS\d+/.test(l)).filter((l) => {
            const p = /^(.+?)\(\d+,\d+\)/.exec(l)?.[1];
            return p ? resolve(proj, p) === resolve(abs) : false;
        }).map((l) => tsHint(l.replace(/^.+?\((\d+),(\d+)\):/, `${rel}:$1:$2`).trim(), proj));
        const others = r.out.split("\n").filter((l) => /error TS\d+/.test(l)).length - mine.length;
        return { checker: "tsc", errors: [...mine, ...(others > 0 && !mine.length ? [`(${others} error(s) in other files of the project — this file itself compiles)`] : [])] };
    }
    if (JS.has(ext)) {
        const r = await tryRun(process.execPath, ["--check", abs], resolve(root), 20_000);
        return { checker: "node --check", errors: r.ok ? [] : r.out.split("\n").filter(Boolean).slice(0, 6).map((l) => l.replace(abs, rel)) };
    }
    if (ext === ".py") {
        const py = onPath("python3", childEnv().PATH ?? "");
        if (!py)
            return undefined;
        // compile to a temp file so no __pycache__ lands in the project
        const out = join(tmpdir(), `stitap-pyc-${process.pid}-${Date.now()}.pyc`);
        const r = await tryRun(py, ["-c", "import py_compile,sys; py_compile.compile(sys.argv[1], cfile=sys.argv[2], doraise=True)", abs, out], resolve(root), 20_000);
        try {
            unlinkSync(out);
        }
        catch { /* not written */ }
        return { checker: "py_compile", errors: r.ok ? [] : r.out.split("\n").filter((l) => l.trim() && !/^Traceback|^\s+File "<string>"/.test(l)).slice(-4).map((l) => l.replace(abs, rel).trim()) };
    }
    if (ext === ".json") {
        try {
            JSON.parse(readFileSync(abs, "utf8"));
            return { checker: "JSON", errors: [] };
        }
        catch (e) {
            return { checker: "JSON", errors: [`${rel}: ${e.message}`] };
        }
    }
    return undefined;
}
/**
 * Compiler errors in a set of files (a card's files): one `tsc --noEmit -p <tsconfig>` run per project for the
 * TypeScript ones (errors filtered to those files), the per-file check for the rest. Missing files are skipped.
 */
export async function compileErrors(files, root) {
    const abs = files.map((f) => resolve(root, f)).filter((f) => existsSync(f));
    const out = [];
    const byProj = new Map();
    for (const f of abs) {
        if (!TS.has(extname(f).toLowerCase())) {
            const d = await diagnose(f, root);
            if (d)
                out.push(...d.errors);
            continue;
        }
        const proj = nearest(f, root, "tsconfig.json");
        if (proj)
            byProj.set(proj, [...(byProj.get(proj) ?? []), f]);
    }
    for (const [proj, fs] of byProj) {
        const tsc = bin("tsc", fs[0], root);
        if (!tsc)
            continue;
        const r = await tryRun(tsc, ["--noEmit", "--pretty", "false", "-p", proj], proj, 120_000);
        if (r.ok)
            continue;
        const want = new Set(fs.map((f) => resolve(f)));
        for (const l of r.out.split("\n")) {
            const m = /^(.+?)\((\d+),(\d+)\):\s*(error TS\d+.*)$/.exec(l.trim());
            if (m && want.has(resolve(proj, m[1])))
                out.push(tsHint(`${relative(resolve(root), resolve(proj, m[1]))}:${m[2]}:${m[3]} ${m[4]}`, proj));
        }
    }
    return out;
}
/**
 * The syntax error Node reports for this JavaScript/TypeScript source, or null when it parses (or the language is not JS/TS).
 * TypeScript is type-stripped first (Node's own stripper keeps line numbers). Catches what `node --check file.ts` misses,
 * e.g. "Identifier 'registerRiderRoutes' has already been declared" from a duplicate import. Synchronous, ~50 ms.
 */
export function parseError(source, file) {
    const ext = extname(file).toLowerCase();
    if (!TS.has(ext) && !JS.has(ext))
        return null;
    let js = source;
    if (TS.has(ext)) {
        if (ext === ".tsx")
            return null; // JSX needs a compiler; not checked here
        try {
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            const strip = process.getBuiltinModule?.("node:module")?.stripTypeScriptTypes;
            if (!strip)
                return null;
            const warn = process.emitWarning;
            process.emitWarning = () => { };
            try {
                js = strip(source, { mode: "strip" });
            }
            finally {
                process.emitWarning = warn;
            }
        }
        catch (e) {
            return `${file}: ${String(e.message).split("\n")[0]}`;
        }
    }
    const dir = mkdtempSync(join(tmpdir(), "stitap-parse-"));
    const tmp = join(dir, ext === ".cjs" ? "x.cjs" : /\bimport\b|\bexport\b/.test(js) || ext !== ".js" ? "x.mjs" : "x.js");
    try {
        writeFileSync(tmp, js);
        const r = spawnSync(process.execPath, ["--check", tmp], { encoding: "utf8", timeout: 20_000 });
        if (r.status === 0 || r.status === null)
            return null;
        const out = `${r.stderr ?? ""}`.split("\n");
        const name = tmp.split(/[\\/]/).pop(); // macOS prints /private/var/… for tmpdir()'s /var/…
        const at = out.findIndex((l) => new RegExp(`[\\\\/]${name.replace(".", "\\.")}:\\d+$`).test(l));
        const line = at >= 0 ? /:(\d+)$/.exec(out[at])?.[1] : undefined;
        const err = out.find((l) => /^\w*Error:/.test(l)) ?? out.filter(Boolean)[0] ?? "syntax error";
        const code = at >= 0 ? out[at + 1]?.trim() : "";
        return `${file}${line ? `:${line}` : ""}: ${err}${code ? `  (line: ${code.slice(0, 160)})` : ""}`;
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
}
/** The note appended to a write_file / patch result: what formatted the file and what the compiler says about it. */
export async function afterEdit(abs, root, o = {}) {
    const notes = [];
    try {
        if (o.format) {
            const f = await formatFile(abs, root);
            if (f)
                notes.push(`formatted with ${f}`);
        }
        if (o.diagnostics !== false) {
            const d = await diagnose(abs, root);
            if (d && d.errors.length) {
                const shown = d.errors.slice(0, MAX_LINES);
                notes.push(`${d.checker} reports ${d.errors.length} problem(s) — fix them before running the check:\n${shown.join("\n")}${d.errors.length > shown.length ? `\n… ${d.errors.length - shown.length} more` : ""}`);
            }
            else if (d)
                notes.push(`${d.checker}: no errors in this file`);
        }
    }
    catch { /* feedback is a bonus; never fail the edit */ }
    return notes.length ? `\n[after the edit: ${notes.join("; ")}]` : "";
}

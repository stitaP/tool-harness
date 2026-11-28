/**
 * `kanban swarm fix <project>`: the harness finds what is wrong in a project and fixes it with several agents at once.
 *
 * 1. Find problems, without a model (facts first):
 *    - every test file is run on its own; a failing file is a problem, with its first failures
 *    - every .js/.mjs/.cjs file is syntax-checked (node --check)
 *    - every relative import/require must point at a file that exists
 *    - every page's local stylesheet, script and image must exist; JavaScript modules that no page loads are reported
 *    - tests without a test script in package.json
 *    - gap, TODO and fix documents in the project root: each section is a problem, with the files it names
 * 2. Group the problems into cards whose file sets never overlap, so parallel agents cannot edit the same file. Each card
 *    writes its own test (tests/fix-NN-<slug>.test.mjs) and must keep the project's passing tests passing.
 * 3. A new board for the run, pinned for this process; the swarm works it with the chosen agents (see swarm.ts).
 */
import { execFile, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
const SKIP = /(^|\/)(node_modules|\.git|\.stitap|\.stitap-worktrees|dist|build|coverage|vendor)(\/|$)/;
// NODE_TEST_CONTEXT from a surrounding test runner makes a child `node --test` report to it and exit 0 even when its tests
// fail: a project's tests are run clean
const cleanEnv = () => { const e = { ...process.env, NODE_NO_WARNINGS: "1" }; delete e.NODE_TEST_CONTEXT; return e; };
const run = (cmd, args, cwd, ms = 120_000) => new Promise((done) => execFile(cmd, args, { cwd, timeout: ms, maxBuffer: 8 << 20, env: cleanEnv() }, (e, so, se) => done({ code: e ? (typeof e.code === "number" ? e.code : 1) : 0, out: `${so}${se}` })));
export function walk(dir, root = dir, out = []) {
    let names = [];
    try {
        names = readdirSync(dir);
    }
    catch {
        return out;
    }
    for (const n of names) {
        const p = join(dir, n), rel = relative(root, p);
        if (SKIP.test(rel))
            continue;
        let st;
        try {
            st = statSync(p);
        }
        catch {
            continue;
        }
        if (st.isDirectory())
            walk(p, root, out);
        else if (st.size < 2_000_000)
            out.push(rel);
    }
    return out;
}
const isTest = (f) => /(\.|-)(test|spec)\.(m?[jt]s|cjs)$/.test(f) || /^tests?\/.*\.(m?js|cjs)$/.test(f) && /test/.test(basename(f));
const isCode = (f) => /\.(m?js|cjs)$/.test(f);
/** The relative imports a JavaScript file names. */
export function importsOf(src) {
    const out = new Set();
    for (const m of src.matchAll(/(?:import\s[^'"]*?from\s*|import\s*\(\s*|require\s*\(\s*|import\s+)['"](\.{1,2}\/[^'"]+)['"]/g))
        out.add(m[1]);
    return [...out];
}
/** Local files a page links to (stylesheets, scripts, images), not URLs. */
export function pageRefs(html) {
    const out = new Set();
    for (const m of html.matchAll(/(?:href|src)\s*=\s*["']([^"'#?]+)["']/gi)) {
        const u = m[1].trim();
        if (!u || /^(https?:|\/\/|data:|mailto:|tel:|javascript:|#)/i.test(u) || /\.html?$/i.test(u) || u.endsWith("/"))
            continue;
        out.add(u.replace(/^\.\//, ""));
    }
    return [...out];
}
/** Sections of gap/TODO/fix documents, with the files each one names. */
export function gapSections(md, known) {
    const parts = md.split(/\n(?=#{2,3} )/).filter((p) => /^#{2,3} /.test(p));
    const leaf = parts.filter((p) => /^### /.test(p)).length ? parts.filter((p) => /^### /.test(p)) : parts;
    return leaf.map((p) => {
        const title = p.split("\n")[0].replace(/^#+\s*(\d+[.)]\s*)?/, "").trim();
        // a named path that does not exist (a doc written before the code moved: server/auth.js) is the project file with the
        // same name when exactly one exists (js/lib/auth.js)
        const byName = (f) => { const hits = [...known].filter((k) => basename(k) === basename(f)); return hits.length === 1 ? hits[0] : null; };
        const files = [...new Set([...p.matchAll(/`([\w./-]+\.[a-z]{1,5})`/g)].map((m) => m[1].replace(/^\.\//, ""))
                .map((f) => (known.has(f) ? f : byName(f) ?? f)))]
            .filter((f) => known.has(f) || /^(src|js|css|lib|app|apps|public|pages|components|server)\//.test(f));
        return { title, detail: p.slice(0, 5000), files };
    }).filter((s) => s.title && !/^(overview|summary|introduction|approach|notes?)$/i.test(s.title));
}
export async function findProblems(dir, log = () => { }) {
    const files = walk(dir), known = new Set(files), out = [];
    // 1. tests, one file at a time
    const tests = files.filter(isTest);
    log(`  checking ${tests.length} test file(s)`);
    for (const t of tests) {
        const r = await run(process.execPath, ["--test", "--test-timeout=60000", t], dir);
        if (r.code === 0)
            continue;
        const fails = r.out.split("\n").filter((l) => /^\s*(✖|not ok)|Error|Assertion|expected|actual/.test(l) && !/^\s+at /.test(l)).slice(0, 14).join("\n");
        const src = (() => { try {
            return readFileSync(join(dir, t), "utf8");
        }
        catch {
            return "";
        } })();
        const targets = importsOf(src).map((i) => relative(dir, resolve(dir, dirname(t), i))).filter((f) => known.has(f) && !isTest(f));
        out.push({ kind: "test", files: [t, ...targets], title: `Make ${t} pass`, detail: `\`node --test ${t}\` fails:\n${fails || r.out.slice(-1500)}` });
    }
    // 2. syntax
    for (const f of files.filter(isCode)) {
        // Node 22+ `--check` passes a broken .js file that uses import/export (module syntax detection): such files are checked
        // as modules through stdin, the rest with --check
        let src = "";
        try {
            src = readFileSync(join(dir, f), "utf8");
        }
        catch {
            continue;
        }
        const esm = f.endsWith(".mjs") || (!f.endsWith(".cjs") && /^\s*(import|export)\s/m.test(src));
        const r = esm ? (() => { const x = spawnSync(process.execPath, ["--input-type=module", "--check"], { cwd: dir, input: src, encoding: "utf8", env: cleanEnv(), timeout: 30_000 }); return { code: x.status ?? 1, out: `${x.stdout}${x.stderr}`.replace(/\[stdin\]/g, f) }; })()
            : await run(process.execPath, ["--check", f], dir, 30_000);
        if (r.code !== 0)
            out.push({ kind: "syntax", files: [f], title: `Fix the syntax error in ${f}`, detail: r.out.split("\n").filter((l) => l && !/^\s+at /.test(l)).slice(0, 8).join("\n") });
    }
    // 3. imports
    for (const f of files.filter((x) => isCode(x) || /\.tsx?$/.test(x))) {
        let src = "";
        try {
            src = readFileSync(join(dir, f), "utf8");
        }
        catch {
            continue;
        }
        const missing = importsOf(src).filter((i) => { const p = resolve(dir, dirname(f), i); return !existsSync(p) && !existsSync(`${p}.js`) && !existsSync(`${p}.mjs`) && !existsSync(`${p}.ts`) && !existsSync(join(p, "index.js")); });
        if (missing.length)
            out.push({ kind: "import", files: [f], title: `${f} imports files that do not exist`, detail: `Missing: ${missing.join(", ")}. Create them or fix the import paths.` });
    }
    // 4. pages
    const pages = files.filter((f) => /\.html?$/i.test(f));
    const loaded = new Set();
    for (const pg of pages) {
        let html = "";
        try {
            html = readFileSync(join(dir, pg), "utf8");
        }
        catch {
            continue;
        }
        const refs = pageRefs(html).map((u) => relative(dir, resolve(dir, dirname(pg), u)));
        refs.forEach((r) => loaded.add(r));
        const missing = refs.filter((r) => !existsSync(join(dir, r)));
        if (missing.length)
            out.push({ kind: "page", files: [pg], title: `${pg} links to files that do not exist`, detail: `Missing: ${missing.join(", ")}.` });
    }
    const browserJs = files.filter((f) => /\.(m?js)$/.test(f) && !isTest(f) && /^(js|public|assets|static|src\/client)\//.test(f));
    if (pages.length && browserJs.length && !browserJs.some((f) => loaded.has(f))) {
        const entry = pages.find((p) => /(^|\/)index\.html?$/i.test(p)) ?? pages[0];
        out.push({ kind: "page", files: [entry], title: `No page loads the JavaScript: ${entry} shows none of the app`, detail: `${pages.length} page(s) and ${browserJs.length} browser module(s) (${browserJs.slice(0, 6).join(", ")}…), but no page has a <script> that loads any of them, so headers, footers and app code never run. Add a module entry script that renders the app shell and load it from ${entry}.` });
    }
    // 5. test script
    if (tests.length) {
        let pkg = null;
        try {
            pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
        }
        catch { /* none */ }
        if (!pkg?.scripts?.test)
            out.push({ kind: "script", files: ["package.json"], title: "npm test runs no tests", detail: `${tests.length} test file(s) but ${pkg ? "package.json has no test script" : "no package.json"}. Add "test": "node --test ${tests.some((t) => t.startsWith("tests/")) ? "tests/" : ""}*.test.*" style script that runs every test file (a folder alone does not work on Node 22+: list the files with a glob).` });
    }
    // 6. gap / TODO / fix documents
    for (const d of files.filter((f) => !f.includes("/") && /\.md$/i.test(f) && /(gap|todo|fix|issue|bug)/i.test(f))) {
        let md = "";
        try {
            md = readFileSync(join(dir, d), "utf8");
        }
        catch {
            continue;
        }
        for (const s of gapSections(md, known))
            out.push({ kind: "gap", files: s.files.length ? s.files : [], title: s.title, detail: `From ${d}:\n${s.detail}` });
    }
    return out;
}
/**
 * Problems → cards whose file sets never overlap: problems that share a file are merged (union-find), so two agents can
 * never edit the same file at the same time. Problems that name no file each stay a card of their own.
 */
export function groupProblems(ps) {
    const parent = ps.map((_, i) => i);
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const owner = new Map();
    ps.forEach((p, i) => { for (const f of p.files.filter((x) => !isTest(x))) {
        const o = owner.get(f);
        if (o === undefined)
            owner.set(f, i);
        else
            parent[find(i)] = find(o);
    } });
    const groups = new Map();
    ps.forEach((p, i) => { const r = find(i); groups.set(r, [...(groups.get(r) ?? []), p]); });
    return [...groups.values()];
}
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || "fix";
/** Project rules to put on every card: the project's own context doc or README, short. */
export function projectRules(dir) {
    for (const c of ["AGENTS.md", "docs/00-context.md", "CONTEXT.md", "README.md"]) {
        try {
            const t = readFileSync(join(dir, c), "utf8").trim();
            if (t)
                return `Project rules (${c}, first part):\n${t.slice(0, 1800)}`;
        }
        catch { /* next */ }
    }
    return "";
}
/** The cards a fix board would get (title and files), without creating anything: what --dry-run prints. */
export function previewFix(problems) {
    return groupProblems(problems).map((g) => ({ title: g.length === 1 ? g[0].title : `${g[0].title} (+${g.length - 1} related)`, files: [...new Set(g.flatMap((p) => p.files))] }));
}
/** Create the fix board for a project: one card per group of problems, ready to run. */
export function planFixBoard(rt, dir, problems) {
    const K = rt.kanban, d = resolve(dir), name = `fix-${basename(d)}-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`;
    const b = K.boards.create(name, `Problems the harness found in ${d}, fixed by the swarm`, d);
    const epic = K.create({ title: `Fix what is wrong in ${basename(d)}`, type: "epic", board: b.id, cwd: d });
    const rules = projectRules(d);
    const passing = walk(d).filter(isTest).filter((t) => !problems.some((p) => p.kind === "test" && p.files[0] === t));
    const cards = [];
    groupProblems(problems).forEach((g, i) => {
        const n = String(i + 1).padStart(2, "0");
        const files = [...new Set(g.flatMap((p) => p.files))];
        const failing = files.filter(isTest);
        const own = `tests/fix-${n}-${slug(g[0].title)}.test.mjs`;
        const title = g.length === 1 ? g[0].title : `${g[0].title} (+${g.length - 1} related)`;
        const body = [
            `The harness found ${g.length === 1 ? "this problem" : `these ${g.length} related problems`} in the project; fix ${g.length === 1 ? "it" : "them"}.`,
            ...g.map((p, k) => `\n## Problem ${k + 1} (${p.kind}): ${p.title}\n${p.detail}`),
            `\n## Rules\n- Touch only: ${[...files.filter((f) => !isTest(f)), own].join(", ")}${failing.length ? ` (and the failing test${failing.length > 1 ? "s" : ""} ${failing.join(", ")} only if ${failing.length > 1 ? "they are" : "it is"} wrong)` : ""}. Other agents are fixing other files at the same time.`,
            `- Write ${own}: an ES module test (import, node:test, node:assert/strict) with real assertions that fail before your fix and pass after it.`,
            `- Keep every existing export and keep the project's other tests passing${passing.length ? ` (${passing.slice(0, 6).join(", ")})` : ""}.`,
            rules ? `\n${rules}` : "",
        ].join("\n");
        const c = K.create({ title, board: b.id, parent: epic.key, cwd: d, files: [...files, own], writes_tests: true,
            test_cmd: `node --test --test-timeout=60000 ${[own, ...failing].join(" ")}`, summary: `${g.map((p) => p.kind).join(", ")}: ${g.map((p) => p.title).join("; ").slice(0, 300)}`, body });
        K.update(c.id, { status: "ready" }, { by: "system", reason: "fix plan from the harness's own checks" });
        cards.push({ key: c.key, title, files });
    });
    return { board: b.name, cards, problems: problems.length };
}

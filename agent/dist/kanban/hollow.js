/**
 * Hollow checks: a card that writes its own check can make it pass without proving anything — a "site healthy" function
 * that just returns True, or a script that only tests that files exist. These helpers find such checks in the scripts a
 * card's test command runs, so the board can refuse them instead of marking the card done.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
const CHECK_NAME = /check|test|verify|health|healthy|ready|live|alive|ping|running|up\b/i;
const CONTENT_PY = /\bopen\(|read_text|read_bytes|\.read\(|json\.load|yaml\.|tomllib|\bre\.(search|match|findall|fullmatch)|subprocess|urlopen|requests\.|socket|http\.client|httpx|\bassert\b|\bsqlite3\b/;
const EXIST_PY = /os\.path\.(isfile|exists|isdir|getsize)|\.exists\(\)|\.is_file\(\)/;
const CONTENT_JS = /readFileSync|readFile\(|fetch\(|spawn|execSync|execFile|exec\(|assert|expect\(|JSON\.parse|request\(/;
const EXIST_JS = /existsSync|statSync|access\(/;
/** The script files a test command runs (python3 x.py, node x.mjs, sh x.sh, ./x.py …) that exist under cwd. */
export function checkScripts(cwd, testCmd) {
    const out = new Set();
    for (const w of testCmd.split(/[\s;&|()]+/)) {
        if (!/\.(py|mjs|cjs|js|ts|sh)$/.test(w))
            continue;
        const p = resolve(cwd, w);
        try {
            if (existsSync(p) && statSync(p).isFile())
                out.add(p);
        }
        catch { /* skip */ }
    }
    return [...out];
}
/** Python functions whose whole body (comments and docstrings aside) is `return True` / `return 0` / `pass`. */
function alwaysTruePy(src) {
    const lines = src.split("\n");
    const hits = [];
    for (let i = 0; i < lines.length; i++) {
        const m = /^(\s*)def\s+(\w+)\s*\(.*\)\s*(->\s*[^:]+)?:\s*$/.exec(lines[i]);
        if (!m || !CHECK_NAME.test(m[2]))
            continue;
        const ind = m[1].length;
        const body = [];
        let inDoc = false;
        for (let j = i + 1; j < lines.length; j++) {
            const l = lines[j];
            if (l.trim() && l.length - l.trimStart().length <= ind)
                break;
            let t = l.trim();
            if (/^("""|''')/.test(t)) {
                const once = t.length > 3 && /("""|''')$/.test(t.slice(3));
                if (!once)
                    inDoc = !inDoc;
                continue;
            }
            if (inDoc || !t || t.startsWith("#"))
                continue;
            t = t.replace(/\s+#.*$/, "");
            body.push(t);
        }
        if (body.length === 1 && /^(return\s+(True|0|None)|pass)$/.test(body[0]))
            hits.push(m[2]);
    }
    return hits;
}
function alwaysTrueJs(src) {
    const hits = [];
    for (const m of src.matchAll(/function\s+(\w+)\s*\([^)]*\)\s*(?::\s*\w+\s*)?\{\s*(?:\/\/[^\n]*\n\s*)*return\s+(?:true|0);?\s*\}/g))
        if (CHECK_NAME.test(m[1]))
            hits.push(m[1]);
    for (const m of src.matchAll(/(?:const|let)\s+(\w+)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>\s*(?:true|\{\s*return\s+true;?\s*\})/g))
        if (CHECK_NAME.test(m[1]))
            hits.push(m[1]);
    return hits;
}
/**
 * A check script that writes files into the project (not a temp folder): pixel4a-lab C2 (2026-11-29) wrote its own
 * Cargo.toml and a one-line lib.rs when they were missing, then "tested" them.
 */
function writesProjectFiles(src, py) {
    const temp = py ? /tempfile|mkdtemp|TemporaryDirectory|tmp_path/ : /tmpdir\(|mkdtemp|os\.tmpdir|TMPDIR/;
    if (temp.test(src))
        return false;
    // only when it also names source files: tests may legitimately write reports or fixtures
    if (!/Cargo\.toml|\blib\.rs|\bmain\.rs|package\.json|["']src["']|\/src\//.test(src))
        return false;
    return py ? /open\([^)]*,\s*["'](w|a|x)b?["']|\.write_text\(|os\.makedirs\(/.test(src) : /\b(writeFileSync|mkdirSync|appendFileSync|writeFile|mkdir)\s*\(/.test(src);
}
/** `cargo test` whose every #[test] is `assert!(true)` (or empty): the crate's tests prove nothing. */
function trivialCargoTests(cwd, testCmd) {
    const m = /cargo\s+test\b(?:[^&|;]*?--manifest-path\s+(\S+))?/.exec(testCmd);
    if (!m)
        return [];
    const crate = resolve(cwd, m[1] ? m[1].replace(/Cargo\.toml$/, "") : ".");
    const files = [];
    const walk = (d, depth = 0) => {
        if (depth > 4 || !existsSync(d))
            return;
        for (const e of readdirSync(d)) {
            if (e === "target" || e.startsWith("."))
                continue;
            const p = join(d, e);
            try {
                if (statSync(p).isDirectory())
                    walk(p, depth + 1);
                else if (p.endsWith(".rs"))
                    files.push(p);
            }
            catch { /* gone */ }
        }
    };
    walk(join(crate, "src"));
    walk(join(crate, "tests"));
    let tests = 0, trivial = 0;
    for (const f of files) {
        const src = readFileSync(f, "utf8");
        for (const t of src.matchAll(/#\[test\]\s*(?:#\[[^\]]*\]\s*)*fn\s+\w+\s*\(\)\s*\{([^{}]*)\}/g)) {
            tests++;
            const body = t[1].replace(/\/\/[^\n]*/g, "").trim();
            if (!body || /^assert!\(\s*true\s*\);?$/.test(body))
                trivial++;
        }
    }
    return tests > 0 && trivial === tests ? [`${m[1] ?? "Cargo.toml"}: every #[test] is empty or assert!(true), so cargo test proves nothing`] : [];
}
/** Reasons the check a test command runs proves nothing (empty when it looks like a real check). */
export function hollowCheck(cwd, testCmd) {
    const reasons = [];
    for (const f of checkScripts(cwd, testCmd)) {
        let src = "";
        try {
            src = readFileSync(f, "utf8");
        }
        catch {
            continue;
        }
        const rel = f.startsWith(resolve(cwd) + "/") ? f.slice(resolve(cwd).length + 1) : f;
        const py = f.endsWith(".py");
        for (const fn of py ? alwaysTruePy(src) : alwaysTrueJs(src))
            reasons.push(`${rel}: ${fn}() always passes without checking anything`);
        if (py ? EXIST_PY.test(src) && !CONTENT_PY.test(src) : EXIST_JS.test(src) && !CONTENT_JS.test(src))
            reasons.push(`${rel}: only checks that files exist; it never reads, runs or calls what it claims to test`);
    }
    for (const f of checkScripts(cwd, testCmd)) {
        let src = "";
        try {
            src = readFileSync(f, "utf8");
        }
        catch {
            continue;
        }
        const rel = f.startsWith(resolve(cwd) + "/") ? f.slice(resolve(cwd).length + 1) : f;
        if (writesProjectFiles(src, f.endsWith(".py")))
            reasons.push(`${rel}: writes project files itself (outside a temporary folder), so it creates what it should be testing`);
    }
    for (const f of checkScripts(cwd, testCmd)) {
        if (!/\.(m?[jt]s|cjs)$/.test(f))
            continue;
        let src = "";
        try {
            src = readFileSync(f, "utf8");
        }
        catch {
            continue;
        }
        const rel = f.startsWith(resolve(cwd) + "/") ? f.slice(resolve(cwd).length + 1) : f;
        for (const r of placeholderTestsJs(src))
            reasons.push(`${rel}: ${r}`);
    }
    for (const r of trivialCargoTests(cwd, testCmd))
        reasons.push(r);
    const pat = namePattern(cwd, testCmd);
    if (pat !== undefined && !testNames(cwd).some((n) => matches(pat, n)))
        reasons.push(`the check filters tests by name "${pat}", but no test in the project has "${pat}" in its name, so it runs nothing and passes. ` +
            `Write the card's tests with names containing "${pat}" (for example test("${pat}: …", …) in tests/${pat.replace(/[^\w-]+/g, "") || "card"}.test.ts).`);
    return reasons;
}
/**
 * The test-name filter a check applies: `--test-name-pattern X` / `-t X` in the command, or the words after `--` of an
 * npm script that ends with such a flag (`"test": "node --test --test-name-pattern"` + `npm test -- checkout`).
 */
export function namePattern(cwd, testCmd) {
    const direct = testCmd.match(/(?:--test-name-pattern|--testNamePattern|(?:^|\s)-t)(?:=|\s+)(["']?)([^\s"']+)\1/);
    if (direct)
        return direct[2];
    let pkg = {};
    try {
        pkg = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8"));
    }
    catch {
        return undefined;
    }
    const m = testCmd.match(/\bnpm\s+(?:run(?:-script)?\s+([\w:.-]+)|(test))\s+--\s+(["']?)([^\s"'&|;]+)\3/);
    if (!m)
        return undefined;
    const body = String(pkg.scripts?.[m[1] ?? m[2]] ?? "");
    return /(--test-name-pattern|--testNamePattern|\s-t)\s*$/.test(body) ? m[4] : undefined;
}
const SKIP = new Set(["node_modules", ".git", "dist", "build", ".stitap", "coverage", ".next"]);
function testNames(cwd) { return testEntries(cwd).map((t) => t.name); }
/** Project-relative test files that have a test whose name matches the filter. */
export function testFilesMatching(cwd, pat) {
    return [...new Set(testEntries(cwd).filter((t) => matches(pat, t.name)).map((t) => t.file))];
}
function testEntries(cwd) {
    const names = [];
    const root = resolve(cwd);
    const walk = (d, depth, inTests) => {
        if (depth > 6)
            return;
        let ents = [];
        try {
            ents = readdirSync(d, { withFileTypes: true });
        }
        catch {
            return;
        }
        for (const e of ents) {
            if (SKIP.has(e.name))
                continue;
            const p = join(d, e.name);
            if (e.isDirectory()) {
                walk(p, depth + 1, inTests || /^(tests?|__tests__)$/.test(e.name));
                continue;
            }
            if (!/\.(m?[jt]sx?|cjs)$/.test(e.name) || !(inTests || /\.(test|spec)\.\w+$/.test(e.name)))
                continue;
            let src = "";
            try {
                src = readFileSync(p, "utf8");
            }
            catch {
                continue;
            }
            for (const t of src.matchAll(/\b(?:test|it|describe|suite)(?:\.\w+)?\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g))
                names.push({ file: p.slice(root.length + 1), name: t[2] });
        }
    };
    walk(cwd, 0, false);
    return names;
}
function matches(pat, name) {
    try {
        return new RegExp(pat).test(name);
    }
    catch {
        return name.includes(pat);
    }
}
/**
 * Test files that pass without testing anything: marked as placeholders (TODO_OWNER / "placeholder"), or whose every
 * test only asserts that a variable is set (`assert.ok(srv)`). DineFlow US0452's journey test did both and was accepted.
 */
export function placeholderTestsJs(src) {
    const out = [];
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "");
    // a placeholder word alone is not enough (TODO_OWNER is a legitimate config value in tests); it only adds to the reason
    const marked = /(\/\/|#|\*)[^\n]*\b(TODO_OWNER|placeholder|not implemented)\b/i.test(src);
    // the bodies of test(...) / it(...) calls, by brace matching from the first "{" after the call
    const bodies = [];
    for (const m of code.matchAll(/(?:^|[^\w.])(?:test|it)\s*\(/g)) {
        // the test function's body: the "{" after "=>" or after "function (…)", not an options object ({ timeout: 20000 })
        const after = code.slice(m.index + m[0].length);
        const fm = after.match(/=>\s*\{|function\s*\w*\s*\([^)]*\)\s*\{/);
        if (!fm)
            continue;
        const open = m.index + m[0].length + fm.index + fm[0].length - 1;
        let depth = 0, i = open;
        for (; i < code.length; i++) {
            const ch = code[i];
            if (ch === "{")
                depth++;
            else if (ch === "}" && --depth === 0)
                break;
        }
        bodies.push(code.slice(open + 1, i));
    }
    if (!bodies.length)
        return out;
    const ASSERT = /\b(assert(?:\.\w+)?|expect)\s*\(/g;
    const trivial = (b) => {
        const calls = [...b.matchAll(ASSERT)];
        if (!calls.length)
            return true;
        // every assertion is truthiness of a bare identifier: assert.ok(srv) / assert(server, "…") / expect(x).toBeTruthy()
        return calls.every((c) => { const rest = b.slice(c.index + c[0].length); return /^\s*[A-Za-z_$][\w$]*\s*(,|\))/.test(rest) && /^(assert(\.ok)?|expect)\s*\($/.test(c[0].replace(/\s+/g, "")); });
    };
    if (bodies.every(trivial))
        out.push(`none of its ${bodies.length} test(s) checks a result: every assertion only checks that a value exists (assert.ok(x)), or there is none${marked ? " (and a comment marks it as a placeholder)" : ""}`);
    return out;
}
/**
 * Route registrations whose handler takes nothing and answers a fixed literal, e.g.
 * `add('GET', '/api/me', () => ({ ok: true, role: 'cashier' }))`. A card told "no screen may hit 404" mounted ~40 of these
 * ahead of the real routes (DineFlow US0455, 2026-11-29): the 404 check passed, real routes were shadowed and earlier
 * journeys broke. Returns the "METHOD /path" of each stub found in `src`.
 */
export function stubRoutes(src) {
    const out = [];
    const re = /\b(?:add|get|post|put|patch|delete|route|app\.\w+|router\.\w+)\(\s*(?:['"`]([A-Z]+)['"`]\s*,\s*)?['"`](\/[^'"`]*)['"`]\s*,\s*(?:['"`][^'"`]*['"`]\s*,\s*)?(?:async\s*)?\(\s*\)\s*=>\s*\(?\s*\{([^{}()]*)\}\s*\)?\s*\)/g;
    for (const m of src.matchAll(re)) {
        // only literals inside: no identifiers other than keys and true/false/null
        const body = m[3].replace(/(['"`])(?:\\.|(?!\1).)*\1/g, "''");
        // a shorthand property (`{ uptime }`) is a variable, not a literal: keep the whole entry as its value
        const values = body.split(",").map((kv) => kv.trim()).filter(Boolean).map((kv) => (kv.includes(":") ? kv.split(":").slice(1).join(":").trim() : kv));
        if (values.every((v) => /^(''|-?\d+(\.\d+)?|true|false|null|\[\s*\]|\{\s*\})$/.test(v)))
            out.push(`${m[1] ?? "ANY"} ${m[2]}`);
    }
    return out;
}

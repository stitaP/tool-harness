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

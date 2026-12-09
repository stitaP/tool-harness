/**
 * Screen gate: static checks of browser screens (an HTML page and the scripts it loads) that unit tests miss.
 * Why: on DineFlow (2026-12-06) five screens rendered blank while every card's tests passed:
 *  - the rider scripts looked up ids the page did not have (getElementById(...) -> null -> addEventListener crash);
 *  - the customer page imported a .ts file the browser cannot load (404);
 *  - screens called /api/... routes the server never registered (404 on every load).
 * Each check is cheap (no browser, no server) and names the exact id, file or route, so a small model can fix it.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
const SKIP_DIRS = new Set(["node_modules", ".git", ".stitap", "dist", "build", "coverage", "media", "tests", "test", ".next", "vendor"]);
const read = (p) => { try {
    return readFileSync(p, "utf8");
}
catch {
    return "";
} };
/** The folder a "/x.js" script path is served from: the nearest ancestor of the page named public/static/www, else the page's folder. */
function webRoot(page) {
    let d = dirname(page);
    for (let i = 0; i < 8; i++) {
        if (/^(public|static|www|web)$/.test(d.split(sep).pop() ?? ""))
            return d;
        const up = dirname(d);
        if (up === d)
            break;
        d = up;
    }
    return dirname(page);
}
const hasBundler = (cwd, page) => {
    for (let d = dirname(page);; d = dirname(d)) {
        try {
            if (readdirSync(d).some((f) => /^(vite|webpack|rollup|esbuild|parcel)\.config\./.test(f)))
                return true;
        }
        catch { /* unreadable */ }
        if (d === cwd || dirname(d) === d || !d.startsWith(cwd))
            return false;
    }
};
/** Local scripts a page loads (script src + static imports, followed), each with the path the page asked for. */
function pageScripts(cwd, page) {
    const html = read(page), root = webRoot(page), bad = [], seen = new Set();
    const local = (ref) => !/^(https?:)?\/\//.test(ref) && !ref.startsWith("data:");
    const at = (from, ref) => ref.startsWith("/") ? join(root, ref.split(/[?#]/)[0]) : resolve(dirname(from), ref.split(/[?#]/)[0]);
    const bundled = hasBundler(cwd, page);
    const visit = (file, asked, from) => {
        if (seen.has(file))
            return;
        if (!existsSync(file)) {
            bad.push(`${relative(cwd, from)} loads "${asked}", which does not exist (${relative(cwd, file)})`);
            return;
        }
        if (/\.tsx?$/.test(file) && !bundled) {
            bad.push(`${relative(cwd, from)} loads "${asked}": a browser cannot run a TypeScript file and the project has no bundler, so it fails to load. Import a .js/.mjs file instead (or serve compiled JS)`);
            return;
        }
        seen.add(file);
        const src = read(file);
        for (const m of src.matchAll(/(?:^|[\s;])import\s+(?:[\w*{}\s,$]+\s+from\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g)) {
            const ref = m[1] ?? m[2];
            if (ref && (ref.startsWith(".") || ref.startsWith("/")) && local(ref))
                visit(at(file, ref), ref, file);
        }
    };
    for (const m of html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi))
        if (local(m[1]))
            visit(at(page, m[1]), m[1], page);
    for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']module["'][^>]*>([\s\S]*?)<\/script>/gi)) {
        for (const i of m[1].matchAll(/import\s+(?:[\w*{}\s,$]+\s+from\s+)?["']([^"']+)["']/g))
            if (local(i[1]) && /^[./]/.test(i[1]))
                visit(at(page, i[1]), i[1], page);
    }
    return { scripts: [...seen], bad };
}
/** ids the scripts look up but neither the page nor any of its scripts creates. */
function missingIds(page, scripts) {
    const html = read(page);
    const js = scripts.map(read).join("\n");
    const known = new Set();
    for (const m of (html + "\n" + js).matchAll(/\bid\s*=\s*\\?["']([\w-]+)\\?["']/g))
        known.add(m[1]);
    for (const m of js.matchAll(/\.id\s*=\s*["'`]([\w-]+)["'`]|\bid\s*:\s*["'`]([\w-]+)["'`]|setAttribute\(\s*["']id["']\s*,\s*["'`]([\w-]+)["'`]/g))
        known.add(m[1] ?? m[2] ?? m[3]);
    const used = new Set();
    for (const m of js.matchAll(/getElementById\(\s*["'`]([\w-]+)["'`]\s*\)/g))
        used.add(m[1]);
    // small wrappers: function el(id) { return document.getElementById(id) } / const $ = (id) => document.getElementById(id)
    const wrappers = new Set();
    for (const m of js.matchAll(/function\s+([\w$]+)\s*\(\s*(\w+)\s*\)\s*\{\s*return\s+document\.getElementById\(\s*\2\s*\)/g))
        wrappers.add(m[1]);
    for (const m of js.matchAll(/(?:const|let|var)\s+([\w$]+)\s*=\s*\(?\s*(\w+)\s*\)?\s*=>\s*document\.getElementById\(\s*\2\s*\)/g))
        wrappers.add(m[1]);
    for (const w of wrappers)
        for (const m of js.matchAll(new RegExp(`(?<![\\w$.])${w.replace(/\$/g, "\\$")}\\(\\s*["'\`]([\\w-]+)["'\`]\\s*\\)`, "g")))
            used.add(m[1]);
    for (const m of js.matchAll(/querySelector\(\s*["'`]#([\w-]+)["'`]\s*\)/g))
        used.add(m[1]);
    return [...used].filter((id) => !known.has(id)).sort();
}
/** API paths the scripts name: any '/api/...' string or template literal outside comments (fetch, EventSource, helpers). */
function clientCalls(scripts) {
    const out = [];
    for (const f of scripts) {
        const src = read(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
        for (const m of src.matchAll(/(["'`])(\/api\/(?:\$\{[^}]*\}|[^"'`\s])*)\1/g)) {
            if (m[1] !== "`" && m[2].includes("${"))
                continue;
            const path = m[2].split("?")[0].replace(/\$\{[^}]*\}/g, "x1").replace(/\/+$/, "");
            if (path.split("/").length > 2 && !/x1x1|\/\//.test(path))
                out.push({ path, file: f });
        }
    }
    return out;
}
const walk = (dir, out = [], depth = 0) => {
    if (depth > 8)
        return out;
    let names = [];
    try {
        names = readdirSync(dir);
    }
    catch {
        return out;
    }
    for (const n of names) {
        if (SKIP_DIRS.has(n) || n.startsWith("."))
            continue;
        const p = join(dir, n);
        let st;
        try {
            st = statSync(p);
        }
        catch {
            continue;
        }
        if (st.isDirectory())
            walk(p, out, depth + 1);
        else
            out.push(p);
    }
    return out;
};
/** Every route the server code names: '/api/x/:id' strings and /^\/api\/x\/([^/]+)$/ regex literals, as matchers. */
export function serverRoutes(cwd) {
    const res = [];
    for (const f of walk(cwd)) {
        if (!/\.(m?[jt]s|cjs)$/.test(f) || /\.(test|spec)\./.test(f) || /[\\/](public|static|www)[\\/]/.test(f))
            continue;
        const src = read(f);
        if (!src.includes("/api"))
            continue;
        for (const m of src.matchAll(/["'`](\/api\/[^"'`\s]*)["'`]/g)) {
            const s = m[1].split("?")[0];
            const prefix = s.endsWith("/") && !/[:$]/.test(s) && s.split("/").filter(Boolean).length >= 2; // "/api/" alone matches nothing
            const body = s.replace(/\/+$/, "").split("/").map((seg) => /^:|\$\{/.test(seg) ? "[^/]+" : seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("/");
            try {
                res.push(new RegExp(`^${body}${prefix ? "(/.*)?" : "/?"}$`));
            }
            catch { /* odd literal */ }
        }
        for (const m of src.matchAll(/\/(\^\\\/api\\\/(?:\\.|\[(?:\\.|[^\]\n])*\]|[^/\n[])*)\/[gimsuy]*/g)) {
            try {
                res.push(new RegExp(m[1]));
            }
            catch { /* not a regex */ }
        }
        // a sub-router mounted at a prefix answers everything under it: router.mount('/api/img', handler), app.use(`/api/x`, r),
        // router.mount(IMG_PREFIX, …) with const IMG_PREFIX = '/api/img' (PortalForge US0291, 2026-12-08: blocked for
        // POST /api/img/capture, which its handler served under exactly such a mount)
        const consts = new Map([...src.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*["'`](\/api[^"'`\s]*)["'`]/g)].map((d) => [d[1], d[2]]));
        for (const m of src.matchAll(/\.(?:mount|use)\(\s*(?:["'`](\/api\/[^"'`\s]+)["'`]|([A-Za-z_$][\w$]*)\s*[,)])/g)) {
            const s = (m[1] ?? consts.get(m[2] ?? "") ?? "").split("?")[0].replace(/\/+$/, "");
            if (!s || /[:$]/.test(s) || s.split("/").filter(Boolean).length < 2)
                continue; // "/api" alone would match every call
            try {
                res.push(new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(/.*)?$`));
            }
            catch { /* odd literal */ }
        }
        // a prefix constant joined to a path: const AI_PREFIX = '/api/ai'; … AI_PREFIX + '/models/search' or `${AI_PREFIX}/models`
        // (PortalForge US0311, 2026-12-08: blocked twice for a route its server registered exactly this way)
        for (const d of src.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*["'`](\/api[^"'`\s]*)["'`]/g)) {
            const [, name, prefix] = d;
            const esc = name.replace(/\$/g, "\\$");
            const joined = [
                ...[...src.matchAll(new RegExp(`\\b${esc}\\s*\\+\\s*["'\`]([^"'\`\\s]*)["'\`]`, "g"))].map((m) => m[1]),
                ...[...src.matchAll(new RegExp(`\`\\$\\{${esc}\\}([^\`\\s]*)\``, "g"))].map((m) => m[1]),
            ];
            for (const tail of ["", ...joined]) {
                const s = (prefix.replace(/\/+$/, "") + tail).split("?")[0];
                const body = s.replace(/\/+$/, "").split("/").map((seg) => /^:|\$\{/.test(seg) ? "[^/]+" : seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("/");
                try {
                    res.push(new RegExp(`^${body}/?$`));
                }
                catch { /* odd literal */ }
            }
        }
    }
    return res;
}
/** The problems of the given pages (HTML files), or of every page under the project's public folders when none are given. */
export function screenProblems(cwd, pages) {
    const all = pages ?? walkPages(cwd);
    const problems = [];
    let routes = null;
    for (const p of all) {
        const abs = resolve(cwd, p);
        if (!existsSync(abs))
            continue;
        const rel = relative(cwd, abs);
        const { scripts, bad } = pageScripts(cwd, abs);
        for (const b of bad)
            problems.push({ page: rel, kind: "bad-import", detail: b });
        const ids = missingIds(abs, scripts);
        if (ids.length)
            problems.push({ page: rel, kind: "missing-id", detail: `scripts look up id${ids.length > 1 ? "s" : ""} ${ids.map((i) => `#${i}`).join(", ")}, which neither ${rel} nor its scripts create: getElementById returns null and the next .addEventListener/.textContent crashes the screen. Add the element${ids.length > 1 ? "s" : ""} to ${rel} (with the tag each script expects), or fix the id in the script` });
        const calls = clientCalls(scripts);
        if (calls.length) {
            routes ??= serverRoutes(cwd);
            if (routes.length >= 3) {
                const unknown = [...new Map(calls.filter((c) => !routes.some((r) => r.test(c.path))).map((c) => [c.path, c])).values()];
                for (const u of unknown)
                    problems.push({ page: rel, kind: "unknown-route", detail: `${relative(cwd, u.file)} calls ${u.path.replace(/x1/g, ":id")}, but no server file registers that route (it answers 404). Add the route on the server, or call the route the server has` });
            }
        }
    }
    return problems;
}
/** Pages a card is responsible for: its HTML files, plus pages that load one of its script files. */
export function cardPages(cwd, files = []) {
    const html = files.filter((f) => /\.html?$/.test(f));
    const scripts = files.filter((f) => /\.(m?js)$/.test(f) && /(^|\/)(public|static|www|web)\//.test(f)).map((f) => resolve(cwd, f));
    if (scripts.length)
        for (const p of walkPages(cwd))
            if (pageScripts(cwd, resolve(cwd, p)).scripts.some((s) => scripts.includes(s)))
                html.push(p);
    return [...new Set(html)];
}
function walkPages(cwd) {
    return walk(cwd).filter((f) => /\.html?$/.test(f) && /[\\/](public|static|www|web)[\\/]/.test(f)).map((f) => relative(cwd, f));
}
export const formatScreenProblems = (ps) => ps.map((p) => `- [${p.kind}] ${p.page}: ${p.detail}`).join("\n");

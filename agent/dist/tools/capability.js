/**
 * capability + adopt: the agent's side of reuse (see kanban/capabilities.ts).
 *
 * capability — search the ready tools of the project (Tool Store, service packs, modules, the capability index), show
 *   one, call an exported function of a finished module by name (the module becomes a tool without writing a wrapper),
 *   or record a module so later work finds it. Calls run through the terminal tool, so the sandbox and approvals apply.
 * adopt — reuse open-source work the way a person does: search npm or GitHub (or look up a PyPI name), check the licence
 *   against the allowed list, get the exact pinned install command (the agent runs it with the terminal tool, which asks
 *   for approval), then record the package in the capability index.
 */
import { existsSync } from "node:fs";
import { extname, relative, resolve } from "node:path";
import { obj, str, enm } from "./types.js";
import { globalIndexPath, matchCapabilities, moduleCap, projectIndexPath, saveIndex } from "../kanban/capabilities.js";
const q = (s) => `'${s.replace(/'/g, `'\\''`)}'`;
/** The shell command that calls `fn` of a module with JSON `args` and prints the JSON result. */
export function callCommand(absPath, fn, args) {
    if (!/^[A-Za-z_$][\w$]*$/.test(fn))
        throw new Error(`"${fn}" is not a function name`);
    const json = JSON.stringify(args);
    if (extname(absPath) === ".py") {
        const py = "import importlib.util,json,sys\ns=importlib.util.spec_from_file_location('m',sys.argv[1]);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)\nprint(json.dumps(getattr(m,sys.argv[2])(*json.loads(sys.argv[3])),default=str))";
        return `python3 -c ${q(py)} ${q(absPath)} ${q(fn)} ${q(json)}`;
    }
    const js = `const m = await import(${JSON.stringify("file://" + absPath)}); const f = m[${JSON.stringify(fn)}]; if (typeof f !== "function") { console.error("not a function: ${fn}"); process.exit(2); } const r = await f(...JSON.parse(process.argv[1])); console.log(JSON.stringify(r ?? null, null, 1));`;
    return `node --input-type=module -e ${q(js)} ${q(json)}`;
}
export const capabilityTool = {
    name: "capability", toolset: "meta", tier: "slm", deferred: true, // reached with use_tool or a card's tool list: adds nothing to every chat's prompt
    description: "Reuse before writing: search ready tools/packs/modules; show one; call a project module's exported function (target file, fn, args); record a module you built.",
    parameters: obj({
        action: enm(["search", "show", "call", "record"], "what to do"),
        query: str("search: what you need, in plain words"),
        target: str("show/call/record: a capability id (store:…, pack:…, module:…) or a project file path"),
        fn: str("call: the exported function name"),
        args: { type: "array", description: "call: the function's arguments as a JSON array", items: {} },
    }, ["action"]),
    async handler(a, ctx) {
        const rt = ctx.rt;
        const cwd = rt.sessionCwd(ctx.session.id);
        const act = String(a.action);
        if (act === "search") {
            const caps = await rt.kanban.capabilitiesAt(cwd);
            const m = matchCapabilities(String(a.query ?? ""), caps, { max: 10, perKind: 4, min: 2 });
            return m.length ? m.map(({ cap, hits }) => `- ${cap.id} [${cap.kind}] ${cap.summary || cap.name} (matches: ${hits.join(", ")})\n  use: ${cap.how ?? cap.source}`).join("\n")
                : "nothing ready matches — write it (small), or try adopt to find an open-source package";
        }
        const target = String(a.target ?? "").trim();
        if (!target)
            return "error: target is required";
        const rel = target.replace(/^module:/, "");
        if (act === "show") {
            const caps = await rt.kanban.capabilitiesAt(cwd);
            const c = caps.find((x) => x.id === target || x.id === `module:${rel}` || x.source === rel);
            return c ? JSON.stringify(c, null, 1) : `no capability "${target}" — capability search finds ids`;
        }
        const abs = resolve(cwd, rel);
        if (!abs.startsWith(resolve(cwd) + "/") || !existsSync(abs))
            return `error: ${rel} is not a file in this project`;
        if (act === "record") {
            const c = moduleCap(cwd, relative(cwd, abs), { origin: { by: "agent", at: new Date().toISOString() } });
            if (!c)
                return `error: ${rel} exports nothing, so there is nothing to reuse`;
            saveIndex(projectIndexPath(cwd), [c]);
            const here = resolve(cwd);
            saveIndex(globalIndexPath(rt.home, rt.cfg.data.capabilities?.global_path), [{ ...c, id: `module:${here.replace(/.*\//, "")}/${c.source}`, project: here }]);
            return `recorded ${c.id}: ${c.summary || "(no summary — add a top comment)"}; exports ${(c.exports ?? []).join(", ")}`;
        }
        if (act === "call") {
            let cmd;
            try {
                cmd = callCommand(abs, String(a.fn ?? ""), Array.isArray(a.args) ? a.args : a.args === undefined ? [] : [a.args]);
            }
            catch (e) {
                return `error: ${e.message}`;
            }
            const term = rt.tools.get("terminal");
            if (!term)
                return "error: the terminal tool is not available";
            const r = await term.handler({ command: cmd }, ctx);
            saveIndex(projectIndexPath(cwd), [], { touch: [`module:${relative(cwd, abs)}`] });
            return typeof r === "string" ? r : r.content;
        }
        return `error: unknown action ${act}`;
    },
};
// ── adopt ───────────────────────────────────────────────────────
export const ALLOWED_LICENSES = ["MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "0BSD", "Unlicense", "MPL-2.0", "Zlib", "BSL-1.0", "CC0-1.0", "PSF-2.0", "Python-2.0"];
/** Normalise a licence string (npm "(MIT OR Apache-2.0)", PyPI "MIT License", classifiers) to SPDX ids. */
export function licenseIds(raw) {
    if (!raw)
        return [];
    const s = raw.replace(/License$/i, "").trim();
    const map = { "mit": "MIT", "apache 2.0": "Apache-2.0", "apache-2.0": "Apache-2.0", "apache software": "Apache-2.0", "apache license 2.0": "Apache-2.0", "bsd": "BSD-3-Clause", "bsd-3-clause": "BSD-3-Clause", "bsd-2-clause": "BSD-2-Clause", "isc": "ISC", "mpl-2.0": "MPL-2.0", "unlicense": "Unlicense", "0bsd": "0BSD", "psf": "PSF-2.0", "python software foundation": "PSF-2.0" };
    return s.split(/\s+(?:OR|AND)\s+|[()]/i).map((x) => x.trim()).filter(Boolean).map((x) => map[x.toLowerCase()] ?? x);
}
export function licenseAllowed(raw, allowed = ALLOWED_LICENSES) {
    const ids = licenseIds(raw);
    return ids.length > 0 && (/\bOR\b/i.test(raw ?? "") ? ids.some((i) => allowed.includes(i)) : ids.every((i) => allowed.includes(i)));
}
async function getJson(f, url) {
    const r = await f(url, { headers: { accept: "application/json", "user-agent": "stitap-harness" }, signal: AbortSignal.timeout(15_000) });
    if (!r.ok)
        throw new Error(`${url} → HTTP ${r.status}`);
    return r.json();
}
export async function searchPackages(ecosystem, query, f = fetch, n = 8) {
    if (ecosystem === "github") {
        const j = await getJson(f, `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=stars&per_page=${n}`);
        return (j.items ?? []).map((r) => ({ ecosystem: "github", name: r.full_name, license: r.license?.spdx_id ?? undefined, summary: (r.description ?? "").slice(0, 200), url: r.html_url, stars: r.stargazers_count, version: r.default_branch }));
    }
    if (ecosystem === "pypi")
        return [await packageInfo("pypi", query.trim().split(/\s+/)[0], f)]; // PyPI has no search API: look up the name
    const j = await getJson(f, `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(query)}&size=${n}`);
    return (j.objects ?? []).map((o) => ({ ecosystem: "npm", name: o.package.name, version: o.package.version, license: o.package.license, summary: (o.package.description ?? "").slice(0, 200), url: o.package.links?.repository ?? o.package.links?.npm }));
}
export async function packageInfo(ecosystem, name, f = fetch) {
    if (ecosystem === "pypi") {
        const j = await getJson(f, `https://pypi.org/pypi/${encodeURIComponent(name)}/json`);
        const cls = (j.info?.classifiers ?? []).find((c) => c.startsWith("License :: OSI Approved :: "));
        return { ecosystem: "pypi", name: j.info.name, version: j.info.version, license: j.info.license_expression || (j.info.license && j.info.license.length < 40 ? j.info.license : cls?.split(" :: ").pop()), summary: (j.info.summary ?? "").slice(0, 200), url: j.info.project_url };
    }
    if (ecosystem === "github") {
        const j = await getJson(f, `https://api.github.com/repos/${name}`);
        let tag;
        try {
            tag = (await getJson(f, `https://api.github.com/repos/${name}/releases/latest`)).tag_name;
        }
        catch { /* no releases */ }
        return { ecosystem: "github", name: j.full_name, version: tag ?? j.default_branch, license: j.license?.spdx_id ?? undefined, summary: (j.description ?? "").slice(0, 200), url: j.html_url, stars: j.stargazers_count };
    }
    const j = await getJson(f, `https://registry.npmjs.org/${name.replace("/", "%2F")}/latest`);
    return { ecosystem: "npm", name: j.name, version: j.version, license: typeof j.license === "string" ? j.license : j.license?.type, summary: (j.description ?? "").slice(0, 200), url: j.homepage };
}
/** The exact, pinned install command for an allowed package (the agent runs it with the terminal tool). */
export function installCommand(p) {
    if (p.ecosystem === "npm")
        return `npm install --save-exact ${p.name}@${p.version}`;
    if (p.ecosystem === "pypi")
        return `python3 -m pip install ${p.name}==${p.version}`;
    return `git clone --depth 1 --branch ${p.version} https://github.com/${p.name}.git vendor/${p.name.replace(/.*\//, "")}`;
}
export const adoptTool = {
    name: "adopt", toolset: "meta", tier: "slm", deferred: true, // rarely needed: reached with use_tool, keeps every chat's tool list small
    description: "Reuse open-source work instead of writing it: search npm or GitHub (or look up a PyPI name), check the licence (MIT, Apache-2.0, BSD, ISC … are allowed), " +
        "plan the exact pinned install command, then record the package after you install it so later work reuses it.",
    parameters: obj({
        action: enm(["search", "check", "plan", "record"], "what to do"),
        ecosystem: enm(["npm", "pypi", "github"], "where to look (default npm)"),
        query: str("search: what you need"),
        name: str("check/plan/record: package name (npm), project name (PyPI) or owner/repo (GitHub)"),
        version: str("record: the version you installed"),
    }, ["action"]),
    async handler(a, ctx) {
        const eco = String(a.ecosystem ?? "npm");
        const allowed = ctx.rt.cfg.data.capabilities?.licenses ?? ALLOWED_LICENSES;
        try {
            if (a.action === "search") {
                const r = await searchPackages(eco, String(a.query ?? ""));
                return r.length ? r.map((p) => `- ${p.name}${p.version ? `@${p.version}` : ""} [${p.license ?? "licence unknown"}${licenseAllowed(p.license, allowed) ? ", allowed" : ", NOT allowed"}]${p.stars !== undefined ? ` ★${p.stars}` : ""}: ${p.summary}`).join("\n") + "\n\nNext: adopt check / plan with the name." : "nothing found";
            }
            const name = String(a.name ?? "").trim();
            if (!name)
                return "error: name is required";
            if (a.action === "record") {
                const cwd = ctx.rt.sessionCwd(ctx.session.id);
                const p = await packageInfo(eco, name).catch(() => ({ ecosystem: eco, name, version: String(a.version ?? ""), license: undefined, summary: "" }));
                const version = String(a.version ?? p.version ?? "");
                const cap = { id: `package:${eco}:${name}`, kind: "package", name, summary: p.summary, keywords: [], source: `${name}@${version}`, license: p.license,
                    how: eco === "npm" ? `import … from "${name}"` : eco === "pypi" ? `import ${name.replace(/-/g, "_")}` : `vendor/${name.replace(/.*\//, "")}`, origin: { by: "adopt", at: new Date().toISOString() } };
                saveIndex(projectIndexPath(cwd), [cap]);
                saveIndex(globalIndexPath(ctx.rt.home, ctx.rt.cfg.data.capabilities?.global_path), [cap]);
                return `recorded ${cap.id} (${cap.source}, ${cap.license ?? "licence unknown"}) in the capability index`;
            }
            const p = await packageInfo(eco, name);
            const ok = licenseAllowed(p.license, allowed);
            const head = `${p.name}@${p.version} — licence ${p.license ?? "unknown"} (${ok ? "allowed" : "NOT allowed"}): ${p.summary}`;
            if (a.action === "check")
                return head;
            if (!ok)
                return `${head}\nNot adopted: the licence is not on the allowed list (${allowed.join(", ")}). Pick another package or ask the owner.`;
            return `${head}\nInstall with the terminal tool (it asks for approval):\n  ${installCommand(p)}\nThen: adopt record ${p.name} (ecosystem ${eco}, version ${p.version}).`;
        }
        catch (e) {
            return `error: ${e.message} (no network, or the name is wrong)`;
        }
    },
};

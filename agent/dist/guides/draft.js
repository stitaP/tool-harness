/**
 * AI draft of a guide workspace's settings, for the user to review. An agent (swarm or local model, the same ones the dataset
 * generators use) reads the guide's outline: every chapter with its size, the rule-based kind, fact counts and an opening
 * sample, plus values in the text that look like versions, hosts or dates. It proposes kinds of task, sections with scope
 * rules, leave-out rules, values treated as variables and sizing, each with a reason. The code then checks the draft:
 * chapter numbers exist, every chapter has a home or a reason to stay out, patterns compile and variables really occur.
 * The draft is saved beside the settings as guide-workspace.draft.json; nothing is applied until the user saves it.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildAgents, parseJson } from "../dataset/qa.js";
import { chapters, findChapters, readLines } from "./workspace.js";
export const DRAFT_FILE = "guide-workspace.draft.json";
const running = new Map();
export function readDraft(dir) {
    const p = join(dir, DRAFT_FILE);
    if (!existsSync(p))
        return null;
    const d = JSON.parse(readFileSync(p, "utf8"));
    if (d.status === "running" && !running.has(dir)) { // the server stopped while this draft was being written
        Object.assign(d, { status: "failed", error: "stopped: the server restarted while the agent was drafting; draft again" });
        write(dir, d);
    }
    return d;
}
/** Minutes one agent may take before the draft moves on to the next agent. */
export const AGENT_MINUTES = Number(process.env.GUIDE_DRAFT_MINUTES) || 12;
function within(p, ms, what) {
    let h;
    return Promise.race([p, new Promise((_, no) => { h = setTimeout(() => no(new Error(`${what} gave no answer in ${ms / 60000} minutes`)), ms); })]).finally(() => clearTimeout(h));
}
const write = (dir, d) => writeFileSync(join(dir, DRAFT_FILE), JSON.stringify(d, null, 1));
/** Values in the text that a writer could mistake for facts: versions, URLs and hosts, dates. */
function candidates(text) {
    const seen = new Map();
    for (const rx of [/\bv?\d+\.\d+(?:\.\d+)*\b/g, /https?:\/\/[\w.-]+(?:\/[\w.-]+)*/g, /\b(?:19|20)\d{2}-\d{2}-\d{2}\b/g, /\b[\w-]+\.(?:com|net|org|local)\b/g])
        for (const m of text.matchAll(rx))
            seen.set(m[0], (seen.get(m[0]) ?? 0) + 1);
    return [...seen.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([v, n]) => `${v} (x${n})`);
}
export function outline(s) {
    const lines = readLines(s.source);
    const found = findChapters(lines);
    const ch = chapters(s);
    const rows = ch.map((c, i) => {
        const f = found[i];
        const to = i + 1 < found.length ? found[i + 1].from : lines.length;
        const sample = lines.slice(f.from + 1, to).join(" ").replace(/\s+/g, " ").trim().slice(0, ch.length > 80 ? 110 : 220); // long guides: shorter samples keep the prompt quick
        return `[${i}] ${c.title} | ${c.words} words | rule kind ${c.kind} | facts ${c.facts}${c.registryGap ? ` (text suggests ~${c.estFacts})` : ""} | ${sample}`;
    });
    return { text: rows.join("\n"), count: ch.length };
}
const SYSTEM = `You plan how to split a product guide into fine-tuning datasets for a small language model, following this method:
- Group content by what the user will ask the model to do (writing queries, building API requests and reading responses, running a tool, looking up a setting, following a procedure, explaining a concept). Content that answers different kinds of task goes into separate sections, even when the guide mixes them.
- Give each piece of knowledge one home. When a topic is repeated in another chapter (for example query syntax inside an API chapter), it belongs only to the section whose task it serves; write scope rules (case-insensitive regular expressions matched against paragraphs) so the other section excludes it and the right section includes it.
- A section with very few facts joins a neighbour; thousands of near-identical entries (long parameter tables) may need their own section.
- Leave out copyright and licence text, tables of contents, change logs, marketing text and empty headings.
- Values that change routinely (version numbers, build numbers, dates, host names, namespace URLs) are variables, not facts: give a regular expression for each kind you see.
- Sizing seen so far for a ~360M model: about 140 training rows per fact gave about 90%, 26 about 70%, 8 about 42%. Tests of 195 to 420 questions per round worked. Prompts with long XML or looked-up facts need a max length of 768 or more.
Reply with ONLY JSON of this shape:
{"kinds":[{"kind":"api","label":"API requests and responses","keywords":["<\\\\w+:\\\\w+","request"]}],
 "leaveOut":["^copyright"],"leaveOutWhy":"...",
 "variables":[{"name":"version numbers","pattern":"\\\\b\\\\d+\\\\.\\\\d+(\\\\.\\\\d+)*\\\\b"}],"variablesWhy":"...",
 "sections":[{"name":"...","kind":"api","chapters":[3,4,5],"include":["..."],"exclude":["..."],"why":"..."}],
 "leftOutChapters":[{"chapter":0,"why":"..."}],
 "minFacts":40,"maxFacts":1500,"splitWhy":"...",
 "targetRowsPerFact":60,"testSize":250,"sizingWhy":"...",
 "maxLen":768,"epochs":2,"modelWhy":"..."}
Every chapter number must appear exactly once, in one section's chapters or in leftOutChapters. Use the numbers in square brackets; a run of chapters may be written as a string range such as "3-17". Keep every "why" to one sentence.`;
export function startDraft(cfg, dir, s, agents) {
    if (running.has(dir))
        return readDraft(dir); // one draft at a time per guide
    const d = { status: "running", started: new Date().toISOString(), log: [] };
    write(dir, d);
    const job = (async () => {
        try {
            const o = outline(s);
            const text = readFileSync(s.source, "utf8");
            const user = `GUIDE: ${s.name}\nCHAPTERS (${o.count}):\n${o.text}\n\nVALUES THAT LOOK VARIABLE:\n${candidates(text).join(", ")}\n\nTarget model: ${s.model.name}, trained on ${s.model.where}.`;
            const names = agents?.length ? agents : s.generator.agents ? s.generator.agents.split(",").map((x) => x.trim()).filter(Boolean) : undefined;
            const pool = buildAgents(cfg, names, (m) => d.log.push(m));
            if (!pool.length)
                throw new Error("no usable agent: set Swarm agents in the settings, or add agents to this profile");
            let lastErr = "";
            for (const a of pool) {
                d.log.push(`asking ${a.name} (${a.prov.model})`);
                write(dir, d);
                try {
                    const t0 = Date.now();
                    const r = await within(a.prov.chat({ messages: [{ role: "system", content: SYSTEM }, { role: "user", content: user }], temperature: 0.2, maxTokens: Math.min(a.maxOut, 12000) }), AGENT_MINUTES * 60000, a.name);
                    d.log.push(`  ${a.name} answered in ${Math.round((Date.now() - t0) / 1000)} s`);
                    const j = parseJson(r.content ?? "");
                    if (!j?.sections?.length)
                        throw new Error("answer had no sections");
                    const { settings, reasons, checks } = apply(s, j, o.count, text);
                    Object.assign(d, { status: "ready", finished: new Date().toISOString(), agent: `${a.name} (${a.prov.model})`, settings, reasons, checks, raw: j });
                    d.log.push(`draft from ${a.name}: ${settings.sections.length} sections, ${checks.length} checks`);
                    write(dir, d);
                    return;
                }
                catch (e) {
                    lastErr = `${a.name}: ${String(e?.message ?? e).slice(0, 300)}`;
                    d.log.push(`  failed: ${lastErr}`);
                    write(dir, d);
                }
            }
            throw new Error(`every agent failed; last: ${lastErr}`);
        }
        catch (e) {
            Object.assign(d, { status: "failed", finished: new Date().toISOString(), error: String(e?.message ?? e) });
            write(dir, d);
        }
        finally {
            running.delete(dir);
        }
    })();
    running.set(dir, job);
    return d;
}
/** Chapter numbers from a list that may hold ranges such as "3-17". */
function nums(a, bad) {
    const out = [];
    const items = (Array.isArray(a) ? a : a == null ? [] : [a]).flatMap((v) => (typeof v === "string" ? v.split(/[,;\s]+/).filter(Boolean) : [v])); // "1-6", "4,44" or [1, 2]
    for (const v of items) {
        const m = /^\s*(\d+)\s*[-–]\s*(\d+)\s*$/.exec(String(v));
        if (m) {
            for (let i = +m[1]; i <= +m[2] && i - +m[1] < 5000; i++)
                out.push(i);
            continue;
        }
        const n = Number(v);
        if (Number.isInteger(n))
            out.push(n);
        else
            bad?.(v);
    }
    return out;
}
/** Rerun the checks on a saved draft's raw answer against the current settings (after the guide or the checks change). */
export function recheck(dir, s) {
    const d = readDraft(dir);
    if (!d?.raw)
        throw new Error("no saved AI answer to recheck; draft again");
    const { settings, reasons, checks } = apply(s, d.raw, outline(s).count, readFileSync(s.source, "utf8"));
    Object.assign(d, { settings, reasons, checks });
    write(dir, d);
    return d;
}
/** Turn the agent's JSON into settings, and check everything a reviewer should not have to. */
export function apply(base, j, nChapters, text) {
    const checks = [];
    const ch = chapters(base);
    const titles = ch.map((c) => c.title);
    const okRx = (p, where) => { try {
        new RegExp(String(p), "i");
        return true;
    }
    catch {
        checks.push(`dropped an invalid pattern in ${where}: ${String(p)}`);
        return false;
    } };
    const strs = (a) => (Array.isArray(a) ? a.map(String).filter(Boolean) : []);
    const kinds = (Array.isArray(j.kinds) && j.kinds.length ? j.kinds : base.kinds).map((k) => ({ kind: String(k.kind ?? "").trim() || "concept", label: String(k.label ?? k.kind ?? ""), keywords: strs(k.keywords).filter((p) => okRx(p, `kind ${k.kind}`)) }));
    // one entry per kind; a kind with no keywords is the fallback
    for (let i = kinds.length - 1; i >= 0; i--)
        if (kinds.findIndex((k) => k.kind === kinds[i].kind) < i) {
            const [dup] = kinds.splice(i, 1);
            const first = kinds.find((k) => k.kind === dup.kind);
            if (!dup.keywords.length)
                first.keywords = [];
        }
    if (!kinds.some((k) => !k.keywords.length))
        kinds.push({ kind: kinds.some((k) => k.kind === "concept") ? "other" : "concept", label: "Everything else", keywords: [] });
    const used = new Map();
    const sections = [];
    const why = {};
    const kindOf = new Map((j.sections ?? []).map((x) => [String(x.name ?? "").trim(), String(x.kind)]));
    const owner = new Map(); // first pass: decide each chapter's one home
    const dups = new Map();
    for (const x of j.sections ?? []) {
        const name = String(x.name ?? "").trim();
        for (const i of nums(x.chapters)) {
            if (i < 0 || i >= nChapters)
                continue;
            const had = owner.get(i);
            if (had === undefined)
                owner.set(i, name);
            else if (had !== name) {
                const better = kindOf.get(name) === ch[i].kind && kindOf.get(had) !== ch[i].kind;
                if (better)
                    owner.set(i, name);
                const k = `${had}\u0000${name}\u0000${better ? name : had}${better ? " (the text reads as " + ch[i].kind + ")" : ""}`;
                dups.set(k, [...(dups.get(k) ?? []), titles[i]]);
            }
        }
    }
    for (const [k, t] of dups) {
        const [a, b, kept] = k.split("\u0000");
        checks.push(`${t.length === 1 ? "1 chapter was" : `${t.length} chapters were`} given to both ${a} and ${b}; kept in ${kept}: ${t.slice(0, 6).join(", ")}${t.length > 6 ? "…" : ""}`);
    }
    for (const x of j.sections ?? []) {
        const name = String(x.name ?? "").trim() || `Section ${sections.length + 1}`;
        const idx = [];
        for (const i of nums(x.chapters, (v) => checks.push(`${name}: chapter number ${v} does not exist, ignored`))) {
            const v = i;
            if (!Number.isInteger(i) || i < 0 || i >= nChapters) {
                checks.push(`${name}: chapter number ${v} does not exist, ignored`);
                continue;
            }
            if (used.has(i) || owner.get(i) !== name)
                continue;
            used.set(i, name);
            idx.push(i);
        }
        if (!idx.length) {
            checks.push(`${name}: no valid chapters, section dropped`);
            continue;
        }
        const kind = kinds.some((k) => k.kind === x.kind) ? String(x.kind) : (checks.push(`${name}: unknown kind ${x.kind}, set to ${kinds[0].kind}`), kinds[0].kind);
        const old = base.sections.find((o) => o.name === name);
        sections.push({ name, kind, chapters: idx.sort((a, b) => a - b).map((i) => titles[i]), scope: { include: strs(x.include).filter((p) => okRx(p, `${name} include`)), exclude: strs(x.exclude).filter((p) => okRx(p, `${name} exclude`)) },
            registry: old?.registry, train: old?.train ?? [], tests: old?.tests ?? [], rounds: old?.rounds ?? [], datasetDir: old?.datasetDir });
        why[name] = String(x.why ?? "");
    }
    const lines = text.split(/\r?\n/);
    const found = findChapters(lines);
    for (const sec of sections) {
        const paras = sec.chapters.flatMap((t) => { const i = titles.indexOf(t); const to = i + 1 < found.length ? found[i + 1].from : lines.length; return lines.slice(found[i].from + 1, to).join("\n").split(/\n\s*\n/).filter((p) => p.trim().length > 40); });
        if (paras.length < 5)
            continue;
        for (const pat of [...sec.scope.exclude]) {
            const rx = new RegExp(pat, "i");
            const hit = paras.filter((p) => rx.test(p) && !sec.scope.include.some((q) => new RegExp(q, "i").test(p))).length;
            if (hit / paras.length > 0.25) {
                sec.scope.exclude = sec.scope.exclude.filter((q) => q !== pat);
                checks.push(`${sec.name}: exclude rule "${pat}" would remove ${Math.round(100 * hit / paras.length)}% of the section's own paragraphs, so it was dropped as too broad`);
            }
        }
    }
    const leftOutIdx = new Set();
    for (const l of j.leftOutChapters ?? [])
        for (const i of nums(l?.chapter ?? l))
            if (i >= 0 && i < nChapters && !used.has(i)) {
                leftOutIdx.add(i);
                why[`left out: ${titles[i]}`] = String(l?.why ?? "");
            }
    const size = (i) => Math.max(ch[i].facts, ch[i].registryGap ? ch[i].estFacts : 0);
    const minF = Number(j.minFacts) || base.split.minFacts;
    for (const sec of sections) {
        const f = sec.chapters.reduce((t, c) => t + size(titles.indexOf(c)), 0);
        if (f < minF)
            checks.push(`${sec.name} has about ${f} facts, under the ${minF}-fact merge size; consider joining it to a neighbour`);
    }
    const heavy = [...leftOutIdx].filter((i) => size(i) >= 20 && !ch[i].leftOut);
    if (heavy.length)
        checks.push(`left out but holding many facts, check these are really out of scope: ${heavy.map((i) => `${titles[i]} (~${size(i)})`).join(", ")}`);
    const homeless = titles.map((t, i) => ({ t, i })).filter(({ i }) => !used.has(i) && !leftOutIdx.has(i));
    if (homeless.length)
        checks.push(`${homeless.length} chapters had no section and no reason to stay out; they show as "not in any section" on the dashboard: ${homeless.slice(0, 8).map((h) => h.t).join(", ")}${homeless.length > 8 ? "…" : ""}`);
    // chapters the agent left out become exact title rules, so the dashboard's leave-out list matches the draft
    const esc = (t) => "^" + t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$";
    const leaveOut = [...strs(j.leaveOut).filter((p) => okRx(p, "leave-out")), ...[...leftOutIdx].map((i) => esc(titles[i]))];
    const variables = (Array.isArray(j.variables) ? j.variables : []).map((v) => ({ name: String(v.name ?? ""), pattern: String(v.pattern ?? "") })).filter((v) => v.pattern && okRx(v.pattern, `variable ${v.name}`))
        .filter((v) => { const n = (text.match(new RegExp(v.pattern, "gi")) ?? []).length; if (!n)
        checks.push(`variable "${v.name}" matches nothing in the guide, dropped`); return n > 0; });
    for (const v of variables) {
        const n = (text.match(new RegExp(v.pattern, "gi")) ?? []).length;
        if (n > 5000)
            checks.push(`variable "${v.name}" matches ${n} places; check it is not too broad`);
    }
    const num = (v, d, lo, hi, label) => { const n = Number(v); if (!Number.isFinite(n))
        return d; if (n < lo || n > hi) {
        checks.push(`${label} ${n} is outside ${lo}-${hi}, kept ${d}`);
        return d;
    } return Math.round(n); };
    const settings = {
        ...base, kinds, variables: variables.length ? variables : base.variables, sections,
        split: { ...base.split, leaveOut, minFacts: num(j.minFacts, base.split.minFacts, 0, 5000, "minFacts"), maxFacts: num(j.maxFacts, base.split.maxFacts, 50, 100000, "maxFacts") },
        targetRowsPerFact: num(j.targetRowsPerFact, base.targetRowsPerFact, 1, 500, "target rows per fact"), testSize: num(j.testSize, base.testSize, 20, 5000, "test size"),
        model: { ...base.model, maxLen: num(j.maxLen, base.model.maxLen, 128, 8192, "max length"), epochs: num(j.epochs, base.model.epochs, 1, 10, "epochs") },
    };
    const reasons = { split: String(j.splitWhy ?? ""), kinds: "", variables: String(j.variablesWhy ?? ""), sizing: String(j.sizingWhy ?? ""), model: String(j.modelWhy ?? ""), leaveOut: String(j.leaveOutWhy ?? ""), sections: why };
    return { settings, reasons, checks };
}

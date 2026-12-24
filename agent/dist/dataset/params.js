/**
 * dataset params: build a structured registry of configuration parameters from a guide.
 *   A. rows      - agents read the flattened "Name | Description | Need Restart? | Default" appendix and return one record per parameter
 *                  (a name must occur in the chunk once line breaks are removed, so nothing is invented)
 *   B. mentions  - every other place in the guides that names a parameter is kept as a snippet (features, prerequisites, warnings)
 *   C. enrich    - agents assign a category from a fixed taxonomy, the value set (type, allowed values, range, unit),
 *                  the parameters it depends on / that it activates, and the feature it belongs to; each claim must be checkable in the text
 * Output: <out>/registry.json (also the index for retrieval) and registry.md
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildAgents, runTasks, parseJson } from "./qa.js";
const squash = (s) => s.replace(/\s+/g, "");
const words = (s) => new Set((s.toLowerCase().match(/[a-z0-9_]{3,}/g) ?? []));
export async function buildRegistry(cfg, o) {
    const cache = join(o.outDir, "cache");
    mkdirSync(cache, { recursive: true });
    const get = (k) => { const p = join(cache, k + ".json"); return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null; };
    const put = (k, v) => writeFileSync(join(cache, k + ".json"), JSON.stringify(v));
    const agents = buildAgents(cfg, o.agents, o.log);
    if (!agents.length)
        throw new Error("no usable swarm agents");
    const rot = (i, j = 0) => agents.map((_, k) => agents[(i + j + k) % agents.length].name);
    const lines = readFileSync(o.doc, "utf8").split("\n");
    const re = new RegExp(o.startPattern);
    let start = -1;
    lines.forEach((l, i) => { if (re.test(l))
        start = i; });
    if (start < 0)
        throw new Error("start pattern not found");
    const table = lines.slice(start), before = lines.slice(0, start);
    o.log(`parameter appendix: lines ${start + 1}-${lines.length} (${table.length} lines)`);
    // A. rows
    const chunks = [];
    for (let i = 0; i < table.length; i += o.chunk)
        chunks.push(table.slice(Math.max(0, i - 6), i + o.chunk).join("\n"));
    const tA = [];
    chunks.forEach((c, i) => {
        if (get(`r_${i}`))
            return;
        tA.push({ key: `r_${i}`, kind: "gen", allowed: rot(i), run: async (a) => {
                const system = `The text is a table flattened from a PDF with columns: Name | Description | Need Restart? | Default Value. Parameter names are CamelCase and often wrap across two or three lines (join the pieces, e.g. "AbortWhenTransientL" + "ateBindingFails" = "AbortWhenTransientLateBindingFails"). The "Need Restart?" cell is either empty or True; the Default cell is the last value in the row (it may be empty, "N/A", a number, a path, "" or a word). Extract EVERY parameter row in the text, including rows cut off at the start or end only if the name and description are complete. Never invent rows. Reply with ONLY JSON: {"params":[{"name":"...","description":"full description as one sentence, wording kept","needsRestart":true|false,"default":"as written or empty string"}]}`;
                const r = await a.prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: c }], temperature: 0, maxTokens: a.maxOut });
                const ps = parseJson(r.content ?? "")?.params;
                if (!Array.isArray(ps))
                    throw new Error("no params parsed");
                put(`r_${i}`, ps);
            } });
    });
    o.log(`${chunks.length} appendix chunks, ${tA.length} to read`);
    if (tA.length)
        await runTasks(agents, tA, 2, o.log);
    const reg = new Map();
    let rejected = 0;
    chunks.forEach((c, i) => {
        const sq = squash(c);
        const cw = words(c);
        for (const p of (get(`r_${i}`) ?? [])) {
            const name = squash(String(p.name ?? ""));
            const desc = String(p.description ?? "").replace(/\s+/g, " ").trim();
            let hit = 0;
            const dw = words(desc);
            for (const w of dw)
                if (cw.has(w))
                    hit++;
            if (!/^[A-Za-z][A-Za-z0-9_.]{3,}$/.test(name) || !sq.includes(name) || (dw.size > 3 && hit / dw.size < 0.8)) {
                rejected++;
                continue;
            }
            const old = reg.get(name);
            if (old && old.description.length >= desc.length)
                continue;
            reg.set(name, { name, description: desc, needsRestart: p.needsRestart === true ? true : p.needsRestart === false ? false : null, default: String(p.default ?? "").trim(), snippets: [] });
        }
    });
    o.log(`${reg.size} parameters read (${rejected} rows rejected)`);
    // B. mentions in the rest of the guides
    const narrative = [...before];
    for (const d of o.extraDocs)
        narrative.push(...readFileSync(d, "utf8").split("\n"));
    const names = [...reg.keys()].filter((n) => n.length >= 8);
    const rx = new Map(names.map((n) => [n, new RegExp(`(?<![A-Za-z0-9_])${n}(?![A-Za-z0-9_])`)]));
    for (let i = 0; i < narrative.length; i++) {
        const l = narrative[i];
        if (l.length < 6)
            continue;
        for (const n of names) {
            const p = reg.get(n);
            if (p.snippets.length >= 4 || !l.includes(n.slice(0, 8)) || !rx.get(n).test(l))
                continue;
            p.snippets.push(narrative.slice(Math.max(0, i - 1), i + 2).join(" ").replace(/\s+/g, " ").slice(0, 380));
        }
    }
    o.log(`${[...reg.values()].filter((p) => p.snippets.length).length} parameters are mentioned in the narrative sections`);
    // C0. taxonomy
    const all = [...reg.values()];
    let tax = get("taxonomy");
    if (!tax) {
        const sample = all.filter((_, i) => i % Math.max(1, Math.floor(all.length / 160)) === 0).map((p) => `${p.name}: ${p.description.slice(0, 110)}`).join("\n");
        const t = { key: "taxonomy", kind: "gen", allowed: rot(0), run: async (a) => {
                const r = await a.prov.chat({ messages: [{ role: "system", content: `You classify configuration parameters of an analytics server. From the sample, define 10 to 14 mutually exclusive categories that an administrator would use (for example caching, query execution, logging, security, database connectivity, memory, scheduling, hierarchies, extenders, ...). Reply with ONLY JSON: {"categories":[{"name":"short name","about":"one line"}]}` }, { role: "user", content: sample }], temperature: 0.2, maxTokens: a.maxOut });
                const c = parseJson(r.content ?? "")?.categories;
                if (!Array.isArray(c) || c.length < 6)
                    throw new Error("no taxonomy");
                put("taxonomy", c);
            } };
        await runTasks(agents, [t], 1, o.log);
        tax = get("taxonomy");
    }
    if (!tax)
        throw new Error("taxonomy failed");
    const catNames = new Set(tax.map((c) => c.name));
    o.log(`categories: ${[...catNames].join(", ")}`);
    // C. enrich in batches
    const B = 8;
    const tC = [];
    for (let i = 0; i < all.length; i += B) {
        const batch = all.slice(i, i + B), key = `e_${i}`;
        if (get(key))
            continue;
        tC.push({ key, kind: "gen", allowed: rot(i / B, 1), run: async (a) => {
                const system = `You document configuration parameters of an analytics server using ONLY the given text. For each parameter return: "category" (exactly one of: ${[...catNames].join(" | ")}); "feature" (the feature or behaviour it controls, 2-6 words); "valueSpec" {"type":"boolean|integer|decimal|percentage|string|path|list|enum","values":[allowed values ONLY if the text states them],"range":"only if stated","unit":"only if stated"}; "dependsOn" (names of OTHER parameters that must be set or enabled for this one to take effect, ONLY if the text says so); "activates" (parameters this one enables or controls, ONLY if the text says so). Never guess: use empty values when the text does not say. Reply with ONLY JSON: {"results":[{"name":"...","category":"...","feature":"...","valueSpec":{"type":"..."},"dependsOn":[],"activates":[]}]}`;
                const user = batch.map((p) => `PARAMETER ${p.name}\nDESCRIPTION: ${p.description}\nDEFAULT: ${p.default || "(none)"}  NEEDS RESTART: ${p.needsRestart}\nMENTIONS: ${p.snippets.join(" | ") || "(none)"}`).join("\n\n");
                const r = await a.prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: user }], temperature: 0, maxTokens: a.maxOut });
                const res = parseJson(r.content ?? "")?.results;
                if (!Array.isArray(res) || !res.length)
                    throw new Error("no enrichment parsed");
                put(key, res);
            } });
    }
    o.log(`${tC.length} enrichment batches`);
    if (tC.length)
        await runTasks(agents, tC, 2, o.log);
    let edges = 0, withValues = 0;
    for (let i = 0; i < all.length; i += B)
        for (const x of (get(`e_${i}`) ?? [])) {
            const p = reg.get(squash(String(x.name ?? "")));
            if (!p)
                continue;
            const text = [p.description, p.default, ...p.snippets].join(" "), tl = text.toLowerCase();
            p.category = catNames.has(x.category) ? x.category : undefined;
            p.feature = typeof x.feature === "string" ? x.feature.slice(0, 60) : undefined;
            const vs = x.valueSpec ?? {};
            const vals = (Array.isArray(vs.values) ? vs.values.map(String) : []).filter((v) => tl.includes(v.toLowerCase()));
            p.valueSpec = { type: String(vs.type ?? "string"), ...(vals.length ? { values: vals } : {}), ...(vs.range && tl.includes(String(vs.range).toLowerCase().slice(0, 6)) ? { range: String(vs.range) } : {}), ...(vs.unit && tl.includes(String(vs.unit).toLowerCase()) ? { unit: String(vs.unit) } : {}) };
            if (vals.length || p.valueSpec.range)
                withValues++;
            const link = (xs) => (Array.isArray(xs) ? xs.map((n) => squash(String(n))).filter((n) => n !== p.name && reg.has(n) && (text.includes(n) || squash(text).includes(n))) : []);
            p.dependsOn = link(x.dependsOn);
            p.activates = link(x.activates);
            edges += p.dependsOn.length + p.activates.length;
        }
    // parameters named inside another parameter's description are related even when the agent gave no direction
    const byName = [...reg.keys()];
    for (const p of reg.values()) {
        const t = squash(p.description);
        for (const n of byName)
            if (n !== p.name && n.length >= 10 && t.includes(n)) {
                p.dependsOn = [...new Set([...(p.dependsOn ?? []), n])];
            }
    }
    const out = { guide: o.doc, taken: new Date().toISOString(), categories: tax, params: [...reg.values()] };
    writeFileSync(join(o.outDir, "registry.json"), JSON.stringify(out, null, 1));
    const byCat = {};
    for (const p of reg.values())
        byCat[p.category ?? "(none)"] = (byCat[p.category ?? "(none)"] ?? 0) + 1;
    const stats = { parameters: reg.size, withNarrative: [...reg.values()].filter((p) => p.snippets.length).length, withDependencies: [...reg.values()].filter((p) => p.dependsOn?.length || p.activates?.length).length, withStatedValues: withValues, restartTrue: [...reg.values()].filter((p) => p.needsRestart).length, categories: byCat };
    writeFileSync(join(o.outDir, "registry.md"), `# Configuration parameter registry\n\n\`\`\`json\n${JSON.stringify(stats, null, 1)}\n\`\`\`\n`);
    return stats;
}

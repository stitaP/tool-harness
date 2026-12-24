/**
 * dataset params-qa: question/answer data for configuration parameters, from registry.json.
 *   exact angles (no LLM, correct by construction): default, restart, category, allowed values, related parameters, category lists
 *   agent angles: explain from scratch, symptom/goal questions that do NOT name the parameter, scenarios with one wrong setting among
 *                 related and unrelated parameters (a second agent checks every scenario against the registry rows)
 * Split: per parameter one angle is held out (never trained); a quarter of the scenarios are held out too.
 * Also writes a retriever-format set (question -> parameter names only) for a small model that only names parameters.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildAgents, runTasks, parseJson, readResults } from "./qa.js";
const hashN = (s) => { let h = 2166136261; for (const c of s) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
} return (h >>> 0) / 4294967296; };
const pick = (xs, seed) => xs[Math.floor(hashN(seed) * xs.length)];
const list = (xs) => (xs.length <= 1 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1]);
export async function buildParamQA(cfg, o) {
    const cache = join(o.outDir, "cache");
    mkdirSync(cache, { recursive: true });
    const get = (k) => { const p = join(cache, k + ".json"); return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null; };
    const put = (k, v) => writeFileSync(join(cache, k + ".json"), JSON.stringify(v));
    const reg = JSON.parse(readFileSync(o.registry, "utf8"));
    const P = reg.params, byName = new Map(P.map((p) => [p.name, p]));
    const items = [];
    const add = (p, angle, qs, answer, names) => items.push({ id: `${p.name}_${angle}`, param: p.name, angle, qs, answer, names });
    // ---- exact angles
    for (const p of P) {
        const d = p.default.trim();
        if (d && d !== '""')
            add(p, "default", [`What is the default value of the configuration parameter ${p.name}?`, `What does ${p.name} default to in AS?`, `If I do not set ${p.name}, which value does AS use?`], `The default value of ${p.name} is ${d}.`);
        if (p.needsRestart !== null)
            add(p, "restart", [`Does changing ${p.name} require restarting AS?`, `Do I need to restart AnalyticServer after I change ${p.name}?`, `Is a restart needed for a new ${p.name} value to take effect?`], p.needsRestart ? `Yes. ${p.name} needs an AS restart before a changed value takes effect.` : `No. A changed ${p.name} value does not need an AS restart.`);
        if (p.category)
            add(p, "category", [`Which category of configuration parameters does ${p.name} belong to?`, `Under which group would I find the parameter ${p.name}?`, `What kind of setting is ${p.name}?`], `${p.name} is a ${p.category} parameter${p.feature ? ` (${p.feature})` : ""}.`);
        const vs = p.valueSpec;
        if (vs?.type === "boolean" && /^(true|false)$/i.test(d))
            add(p, "values", [`What values can ${p.name} take?`, `Which values does the parameter ${p.name} accept?`, `Is ${p.name} a true/false setting, and what is its default?`], `${p.name} is a boolean parameter: it accepts True or False, and its default is ${d}.`);
        else if (vs?.values?.length)
            add(p, "values", [`What values can ${p.name} take?`, `Which values does the parameter ${p.name} accept?`, `List the allowed settings for ${p.name}.`], `${p.name} accepts ${list(vs.values)}${d ? `; its default is ${d}` : ""}.`);
        else if (vs?.range)
            add(p, "values", [`What range of values does ${p.name} accept?`, `Which values are valid for ${p.name}?`, `What is the allowed range of ${p.name}?`], `${p.name} accepts ${vs.range}${vs.unit ? ` ${vs.unit}` : ""}${d ? `; its default is ${d}` : ""}.`);
        const rel = [...new Set([...(p.dependsOn ?? []), ...(p.activates ?? [])])].filter((n) => byName.has(n));
        if (rel.length)
            add(p, "related", [`Which other configuration parameters does ${p.name} work together with?`, `Which parameters are related to ${p.name}?`, `What other settings should I look at when I change ${p.name}?`], `${p.name} works together with ${list(rel)}.`, rel);
    }
    const byCat = new Map();
    for (const p of P)
        if (p.category)
            (byCat.get(p.category) ?? byCat.set(p.category, []).get(p.category)).push(p);
    let ci = 0;
    for (const [cat, ps] of byCat) {
        const sorted = [...ps].sort((a, b) => hashN("c" + a.name) - hashN("c" + b.name));
        for (let i = 0; i + 6 <= sorted.length && i < 60; i += 6) {
            const g = sorted.slice(i, i + 6).map((p) => p.name);
            items.push({ id: `cat_${ci++}`, param: g[0], angle: "category_list", qs: [`Name some configuration parameters in the ${cat} category.`, `Which AS configuration parameters belong to ${cat}?`], answer: `Parameters in the ${cat} category include ${list(g)}.`, names: g });
        }
    }
    o.log(`${items.length} exact-angle items`);
    // ---- agent angles: explain + symptom (batches of 6 parameters)
    const agents = buildAgents(cfg, o.agents, o.log);
    if (!agents.length)
        throw new Error("no usable swarm agents");
    const rot = (i, j = 0) => agents.map((_, k) => agents[(i + j + k) % agents.length].name);
    const B = 6, rich = P.filter((p) => p.description.length >= 50);
    const tE = [];
    for (let i = 0; i < rich.length; i += B) {
        const batch = rich.slice(i, i + B), key = `x_${i}`;
        if (get(key))
            continue;
        tE.push({ key, kind: "gen", allowed: rot(i / B), run: async (a) => {
                const system = `You write training questions for administrators about AnalyticServer (AS) configuration parameters, using ONLY the given parameter record. For EACH parameter write: (1) "explain": two differently worded questions asking for a detailed explanation of the parameter from scratch, and an "explainAnswer" of 250-600 characters that states what it controls, its default, whether a restart is needed, and what it relates to (only facts present in the record); (2) "symptoms": two questions in which an administrator describes a goal or a problem in plain words WITHOUT using the parameter's name (nor any CamelCase word), where this parameter is the relevant setting, and a "symptomAnswer" of 120-300 characters that names the parameter and gives the reason from the record. Never add outside facts; use exact names and values. Reply with ONLY JSON: {"results":[{"name":"...","explain":["q1","q2"],"explainAnswer":"...","symptoms":["q1","q2"],"symptomAnswer":"..."}]}`;
                const user = batch.map((p) => `PARAMETER ${p.name}\nDESCRIPTION: ${p.description}\nDEFAULT: ${p.default || "(none)"}  NEEDS RESTART: ${p.needsRestart}  CATEGORY: ${p.category}\nRELATED: ${[...(p.dependsOn ?? []), ...(p.activates ?? [])].join(", ") || "(none stated)"}\nGUIDE TEXT: ${p.snippets.slice(0, 2).join(" | ") || "(none)"}`).join("\n\n");
                const r = await a.prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: user }], temperature: 0.4, maxTokens: a.maxOut });
                const res = parseJson(r.content ?? "")?.results;
                if (!Array.isArray(res) || !res.length)
                    throw new Error("no explanations parsed");
                put(key, { writer: a.name, res });
            } });
    }
    // scenarios
    const cand = P.filter((p) => p.valueSpec?.type === "boolean" && /^(true|false)$/i.test(p.default.trim()) && /^when (true|false)/i.test(p.description) && p.category).sort((a, b) => hashN("s" + a.name) - hashN("s" + b.name)).slice(0, o.scenarios);
    const tS = [];
    const SB = 3;
    for (let i = 0; i < cand.length; i += SB) {
        const batch = cand.slice(i, i + SB), key = `s_${i}`;
        if (get(key))
            continue;
        const pool = (p) => {
            const same = P.filter((q) => q.category === p.category && q.name !== p.name && q.description.length > 40);
            const other = P.filter((q) => q.category !== p.category && q.description.length > 40);
            return { related: [pick(same, "r1" + p.name), pick(same, "r2" + p.name)], unrelated: [pick(other, "u1" + p.name), pick(other, "u2" + p.name)] };
        };
        const sets = batch.map((p) => ({ p, ...pool(p) }));
        tS.push({ key, kind: "gen", allowed: rot(i / SB, 2), run: async (a) => {
                const system = `You write troubleshooting scenarios for AnalyticServer (AS) administrators from parameter records. For each case a CULPRIT parameter is given (a True/False setting) plus two RELATED and two UNRELATED parameters. Write: "settings" (a short list "Name = value" including the culprit set to the value that makes the behaviour in its description NOT happen, the two related ones and the two unrelated ones set to plausible values, all other than the culprit set to their defaults), "symptom" (what the administrator observes, consistent with the culprit's description), "question" (asks which setting is wrong and how to fix it, mentioning the settings), "answer" (150-400 characters: names the culprit, explains why from its description, states the correct value, and says the other settings are not the cause). Use ONLY the records. Reply with ONLY JSON: {"results":[{"culprit":"name","settings":["A = x"],"symptom":"...","question":"...","answer":"..."}]}`;
                const rec = (p, role) => `${role} ${p.name}: ${p.description} DEFAULT ${p.default}`;
                const user = sets.map((s, k) => `CASE ${k}\n${rec(s.p, "CULPRIT")}\n${s.related.map((q) => rec(q, "RELATED")).join("\n")}\n${s.unrelated.map((q) => rec(q, "UNRELATED")).join("\n")}`).join("\n\n");
                const r = await a.prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: user }], temperature: 0.4, maxTokens: a.maxOut });
                const res = parseJson(r.content ?? "")?.results;
                if (!Array.isArray(res) || !res.length)
                    throw new Error("no scenarios parsed");
                put(key, { writer: a.name, res, sets: sets.map((s) => ({ c: s.p.name, r: s.related.map((q) => q.name), u: s.unrelated.map((q) => q.name) })) });
            } });
    }
    o.log(`${tE.length} explanation batches, ${tS.length} scenario batches`);
    if (tE.length + tS.length)
        await runTasks(agents, [...tE, ...tS], 2, o.log);
    const known = new Set(P.map((p) => p.name));
    let badE = 0, badS = 0;
    for (let i = 0; i < rich.length; i += B) {
        const c = get(`x_${i}`);
        if (!c)
            continue;
        for (const x of c.res) {
            const p = byName.get(String(x.name ?? ""));
            if (!p)
                continue;
            const names = (s) => (s.match(/[A-Z][A-Za-z0-9]{6,}/g) ?? []).filter((n) => /[a-z]/.test(n) && /[A-Z].*[A-Z]/.test(n));
            const okNames = (s) => names(s).every((n) => known.has(n));
            const ea = String(x.explainAnswer ?? "").trim(), sa = String(x.symptomAnswer ?? "").trim();
            const eq = (Array.isArray(x.explain) ? x.explain : []).map(String).filter((q) => q.length > 14 && q.includes(p.name));
            const sq = (Array.isArray(x.symptoms) ? x.symptoms : []).map(String).filter((q) => q.length > 14 && !names(q).length);
            const dOk = !p.default.trim() || ea.includes(p.default.trim().replace(/^"|"$/g, "")) || p.default.trim().length < 2;
            if (eq.length && ea.length >= 120 && ea.includes(p.name) && okNames(ea) && dOk)
                add(p, "explain", eq, ea);
            else
                badE++;
            if (sq.length && sa.includes(p.name) && sa.length >= 40 && okNames(sa))
                add(p, "symptom", sq, sa, [p.name]);
            else
                badS++;
        }
    }
    // scenario checks: another agent
    const scen = [];
    cand.forEach((_, idx) => { });
    for (let i = 0; i < cand.length; i += SB) {
        const c = get(`s_${i}`);
        if (!c)
            continue;
        c.res.forEach((x, k) => {
            const set = c.sets[k];
            if (!set)
                return;
            const q = `${String(x.symptom ?? "").trim()} Settings: ${(Array.isArray(x.settings) ? x.settings : []).join("; ")}. ${String(x.question ?? "").trim()}`;
            const a = String(x.answer ?? "").trim();
            if (String(x.culprit) !== set.c || !a.includes(set.c) || a.length < 80 || !Array.isArray(x.settings) || !x.settings.some((s) => s.includes(set.c)) || ![...set.r, ...set.u].every((n) => q.includes(n)) || !names(a).every((n) => known.has(n))) {
                badS++;
                return;
            }
            scen.push({ c: set.c, names: [set.c, ...set.r], q, a, writer: c.writer });
        });
    }
    function names(s) { return (s.match(/[A-Z][A-Za-z0-9]{6,}/g) ?? []).filter((n) => /[a-z]/.test(n) && /[A-Z].*[A-Z]/.test(n)); }
    const tV = [];
    const V = 6;
    for (let i = 0; i < scen.length; i += V) {
        const batch = scen.slice(i, i + V), key = `sv_${i}`;
        if (get(key))
            continue;
        const writers = new Set(batch.map((b) => b.writer));
        tV.push({ key, kind: "verify", allowed: rot(i / V, 3).filter((n) => !writers.has(n) || agents.length < 3), run: async (a) => {
                const system = `You check troubleshooting scenarios about configuration parameters. For each item decide whether the ANSWER is correct given the parameter records, i.e. the named culprit setting really would cause the symptom according to its description and the stated fix value is right, and the scenario is not ambiguous. Reply with ONLY JSON: {"results":[{"i":0,"ok":true}]}`;
                const user = batch.map((b, k) => `#${k}\nCULPRIT RECORD: ${byName.get(b.c).description} DEFAULT ${byName.get(b.c).default}\nSCENARIO: ${b.q}\nANSWER: ${b.a}`).join("\n\n");
                const r = await a.prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: user }], temperature: 0, maxTokens: a.maxOut });
                const res = readResults(r.content ?? "", batch.length, key, (x) => x.ok !== true);
                put(key, res.map((x) => ({ i: Number(x.i), ok: x.ok === true })));
            } });
    }
    if (tV.length)
        await runTasks(agents, tV, 2, o.log);
    let nScen = 0;
    for (let i = 0; i < scen.length; i += V) {
        const c = get(`sv_${i}`);
        if (!c)
            continue;
        for (const x of c) {
            const s = scen[i + x.i];
            if (s && x.ok) {
                items.push({ id: `scn_${s.c}`, param: s.c, angle: "scenario", qs: [s.q], answer: s.a, names: s.names, kind: "scenario" });
                nScen++;
            }
        }
    }
    o.log(`${nScen}/${scen.length} scenarios verified; ${badE} explanation and ${badS} symptom/scenario records rejected`);
    // ---- split
    const byParam = new Map();
    for (const it of items)
        if (it.angle !== "scenario" && it.angle !== "category_list")
            (byParam.get(it.param) ?? byParam.set(it.param, []).get(it.param)).push(it);
    const held = new Set();
    const tested = [];
    for (const [, xs] of byParam) {
        if (xs.length < 3)
            continue;
        const pool = xs.filter((x) => x.angle !== "category");
        const h = [...(pool.length ? pool : xs)].sort((a, b) => hashN("h" + a.id) - hashN("h" + b.id))[0];
        held.add(h.id);
        tested.push(h);
    }
    const scn = items.filter((i) => i.angle === "scenario");
    const scnTest = scn.filter((s) => hashN("t" + s.id) < 0.25);
    for (const s of scnTest) {
        held.add(s.id);
        tested.push(s);
    }
    const row = (it, q, tag) => ({ id: `${it.id}_${tag}`, confirmed: true, skill: "config_param", question_type: it.angle, guide_name: o.guide, page_ref: "Appendix", source: "harness-params", topic: it.param, messages: [{ role: "user", content: q }, { role: "assistant", content: it.answer }] });
    const trainItems = items.filter((i) => !held.has(i.id));
    const train = trainItems.flatMap((it) => it.qs.map((q, k) => row(it, q, "q" + k)));
    const valid = tested.map((it) => row(it, it.qs[0], "t"));
    const varied = tested.filter((it) => it.qs.length > 1).map((it) => ({ id: `${it.id}_v1`, base: `${it.id}_t`, kind: it.angle === "scenario" ? "scenario" : "valid", variant: 1, unit: it.param, page: 0, topic: it.param, question: it.qs[1], original: it.qs[0], reference: it.answer }));
    const retr = (it, q, tag) => ({ id: `${it.id}_${tag}_r`, source: "harness-params-retriever", topic: it.param, messages: [{ role: "user", content: `Which configuration parameters are involved? Answer with parameter names only.\n${q}` }, { role: "assistant", content: `Parameters: ${(it.names ?? [it.param]).join(", ")}` }] });
    const retrAngles = new Set(["symptom", "scenario", "related", "category_list", "explain"]);
    const retrTrain = trainItems.filter((i) => retrAngles.has(i.angle)).flatMap((it) => it.qs.map((q, k) => retr(it, q, "q" + k)));
    const retrValid = tested.filter((i) => retrAngles.has(i.angle)).map((it) => retr(it, it.qs[0], "t"));
    const jl = (xs) => xs.map((x) => JSON.stringify(x)).join("\n") + "\n";
    writeFileSync(join(o.outDir, "sft_train.jsonl"), jl(train));
    writeFileSync(join(o.outDir, "sft_valid.jsonl"), jl(valid));
    writeFileSync(join(o.outDir, "sft_train_retriever.jsonl"), jl(retrTrain));
    writeFileSync(join(o.outDir, "retriever_valid.jsonl"), jl(retrValid));
    writeFileSync(join(o.outDir, "varied_evalset.json"), JSON.stringify(varied, null, 1));
    const cnt = (xs) => xs.reduce((m, x) => ((m[x.angle] = (m[x.angle] ?? 0) + 1), m), {});
    const stats = { parameters: P.length, items: items.length, trainRows: train.length, testQuestions: valid.length, retrieverTrainRows: retrTrain.length, retrieverTestQuestions: retrValid.length, scenariosVerified: nScen, scenariosHeldOut: scnTest.length, trainAngles: cnt(trainItems), testAngles: cnt(tested) };
    writeFileSync(join(o.outDir, "report.md"), `# Configuration-parameter dataset\n\nOne angle per parameter and a quarter of the scenarios are held out; test questions are about trained parameters but never in training.\n\n\`\`\`json\n${JSON.stringify(stats, null, 1)}\n\`\`\`\n`);
    return stats;
}

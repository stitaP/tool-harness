/**
 * dataset build-related: a dataset whose test asks NEW questions about facts that ARE in training.
 *   1. facts    - each manual section is cut into atomic facts, each with a supporting quote that must occur in the section
 *   2. angles   - every fact is asked from several angles (definition, why, how, consequence, ...) with two wordings and one short answer
 *   3. verify   - a different agent checks each answer against the quote
 *   4. split    - per fact, ONE angle (both wordings) is held back as the test; the other angles are trained.
 *                 So a test question is about a trained fact but is never itself in training.
 * Outputs a dataset dir the finetune loop can read (sft_train.jsonl, sft_valid.jsonl, qa_verified.jsonl) for a big-model profile,
 * a second dir `<out>_small` with the short-answer profile for small models, and varied_evalset.json (the held-out questions reworded).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildAgents, runTasks, splitPages, makeUnits, parseJson, readResults } from "./qa.js";
const ANGLES = ["definition", "parameter", "why", "how", "consequence", "troubleshooting", "compare", "yesno", "cloze", "list"];
const SMALL_ANGLES = new Set(["definition", "parameter", "cloze", "yesno", "how"]);
const LOW_PRIORITY = ["cloze", "list", "yesno"];
const norm = (s) => s.toLowerCase().replace(/\s+/g, " ").replace(/[^a-z0-9 ._/%-]/g, "").trim();
const hashN = (s) => { let h = 2166136261; for (const c of s) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
} return (h >>> 0) / 4294967296; };
const toks = (s) => new Set(norm(s).split(" ").filter((w) => w.length > 2));
export async function buildRelated(cfg, o) {
    const cache = join(o.outDir, "cache");
    mkdirSync(cache, { recursive: true });
    const get = (k) => { const p = join(cache, k + ".json"); return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null; };
    const put = (k, v) => writeFileSync(join(cache, k + ".json"), JSON.stringify(v));
    const agents = buildAgents(cfg, o.agents, o.log);
    if (!agents.length)
        throw new Error("no usable swarm agents");
    const units = makeUnits(splitPages(readFileSync(o.doc, "utf8")), { from: o.from, prefix: "m" });
    const rot = (i, j = 0) => agents.map((_, k) => agents[(i + j + k) % agents.length].name);
    // 1. facts
    const t1 = [];
    units.forEach((u, i) => {
        if (get(`f_${u.id}`))
            return;
        t1.push({ key: `f_${u.id}`, kind: "gen", allowed: rot(i), run: async (a) => {
                const system = `You index a software manual. Read the SECTION and list EVERY atomic fact a user could be asked about: one predicate each (a definition, a default or value, a step, a condition, an effect, an option, a restriction, a path or menu location). Table rows and list items are separate facts. Each fact: a self-contained sentence of at most 28 words that names the feature or object (no "it" or "this"), plus a QUOTE copied EXACTLY from the section (at most 40 words) that supports it. Skip page headers, tables of contents and navigation text. Reply with ONLY JSON: {"facts":[{"fact":"...","quote":"...","type":"definition|parameter|procedure|condition|effect|option|restriction"}]}`;
                const r = await a.prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: `SECTION: ${u.title}\n\n${u.text}` }], temperature: 0.1, maxTokens: a.maxOut });
                const fs = parseJson(r.content ?? "")?.facts ?? [];
                if (!fs.length)
                    throw new Error("no facts parsed");
                put(`f_${u.id}`, fs);
            } });
    });
    o.log(`${units.length} sections, ${t1.length} to index`);
    if (t1.length)
        await runTasks(agents, t1, 2, o.log);
    const facts = [];
    let dropped = 0;
    for (const u of units) {
        const nu = norm(u.text), seen = new Set();
        (get(`f_${u.id}`) ?? []).forEach((f, k) => {
            const text = String(f.fact ?? "").trim(), quote = String(f.quote ?? "").trim();
            const qt = toks(quote), ut = toks(u.text);
            let hit = 0;
            for (const w of qt)
                if (ut.has(w))
                    hit++;
            const supported = quote.length > 12 && (nu.includes(norm(quote)) || (qt.size > 3 && hit / qt.size >= 0.9));
            if (text.length < 20 || !supported || seen.has(norm(text))) {
                dropped++;
                return;
            }
            seen.add(norm(text));
            facts.push({ id: `${u.id}_f${k}`, unit: u.id, pages: u.pages, text, quote, type: String(f.type ?? "") });
        });
    }
    o.log(`${facts.length} facts with a verified quote (${dropped} dropped)`);
    // 2. angles
    const t2 = [];
    const B = 4;
    const groups = [];
    for (let i = 0; i < facts.length; i += B)
        groups.push(facts.slice(i, i + B));
    groups.forEach((g, i) => {
        if (get(`g_${i}`))
            return;
        t2.push({ key: `g_${i}`, kind: "gen", allowed: rot(i, 1), run: async (a) => {
                const system = `You write training questions about a software manual so that a model learns each fact from several angles. For EACH fact write exactly ${o.angles} items with DIFFERENT angles chosen from: ${ANGLES.join(", ")} (pick the angles that fit the fact; "compare" needs two things the fact itself names; "yesno" must have a TRUE statement asked as a question and answered "Yes, ..." with the reason; "cloze" is a sentence with a blank asked as a question). Each item: "question" (stands alone: names the feature, never "this", "above" or "the manual"), "reworded" (the same ask in clearly different words and sentence shape), and "answer" (at most 300 characters, uses ONLY information in the FACT and QUOTE, exact names and values, answered directly). Never add outside knowledge. Reply with ONLY JSON: {"results":[{"i":0,"items":[{"angle":"why","question":"...","reworded":"...","answer":"..."}]}]}`;
                const user = g.map((f, k) => `#${k}\nFACT: ${f.text}\nQUOTE: ${f.quote}`).join("\n\n");
                const r = await a.prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: user }], temperature: 0.5, maxTokens: a.maxOut });
                const res = readResults(r.content ?? "", g.length, `g_${i}`);
                put(`g_${i}`, { writer: a.name, res });
            } });
    });
    o.log(`${groups.length} fact groups, ${t2.length} to write`);
    if (t2.length)
        await runTasks(agents, t2, 2, o.log);
    const qas = [];
    groups.forEach((g, i) => {
        const c = get(`g_${i}`);
        if (!c)
            return;
        for (const r of c.res) {
            const f = g[Number(r.i)];
            if (!f || !Array.isArray(r.items))
                continue;
            const used = new Set();
            for (const it of r.items) {
                const angle = String(it.angle ?? "").toLowerCase();
                const q1 = String(it.question ?? "").trim(), q2 = String(it.reworded ?? "").trim(), ans = String(it.answer ?? "").trim();
                if (!ANGLES.includes(angle) || used.has(angle) || q1.length < 14 || q2.length < 14 || ans.length < 6 || ans.length > 420 || norm(q1) === norm(q2))
                    continue;
                used.add(angle);
                qas.push({ id: `${f.id}_${angle}`, fact: f.id, unit: f.unit, pages: f.pages, angle, q1, q2, answer: ans, writer: c.writer, topic: f.text.slice(0, 60) });
            }
        }
    });
    o.log(`${qas.length} question sets written`);
    // 3. verify with a different agent
    const factById = new Map(facts.map((f) => [f.id, f]));
    const t3 = [];
    const V = 10;
    for (let i = 0; i < qas.length; i += V) {
        const batch = qas.slice(i, i + V), key = `v_${i}`;
        if (get(key))
            continue;
        const writers = new Set(batch.map((b) => b.writer));
        const allowed = rot(i / V, 2).filter((n) => !writers.has(n) || writers.size > 1 && agents.length < 3);
        t3.push({ key, kind: "verify", allowed: allowed.length ? allowed : rot(i / V), run: async (a) => {
                const system = `You fact-check training pairs against the manual. For each item decide: is the ANSWER fully supported by the SOURCE quote, correct for the QUESTION (and for the reworded question), free of invented names, values or steps, and does the question have one clear intended answer? Reply with ONLY JSON: {"results":[{"i":0,"ok":true}]}`;
                const user = batch.map((b, k) => `#${k}\nSOURCE: ${factById.get(b.fact).quote}\nQUESTION: ${b.q1}\nREWORDED: ${b.q2}\nANSWER: ${b.answer}`).join("\n\n");
                const r = await a.prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: user }], temperature: 0, maxTokens: a.maxOut });
                const res = readResults(r.content ?? "", batch.length, key, (x) => x.ok !== true);
                put(key, res.map((x) => ({ i: Number(x.i), ok: x.ok === true })));
            } });
    }
    o.log(`${t3.length} verification batches`);
    if (t3.length)
        await runTasks(agents, t3, 2, o.log);
    let verified = 0;
    for (let i = 0; i < qas.length; i += V) {
        const c = get(`v_${i}`);
        if (!c)
            continue;
        for (const x of c) {
            const b = qas[i + x.i];
            if (b) {
                b.ok = x.ok;
                if (x.ok)
                    verified++;
            }
        }
    }
    const good = qas.filter((q) => q.ok);
    o.log(`${verified}/${qas.length} verified`);
    // 4. split: one angle per fact is the test
    const byFact = new Map();
    for (const q of good)
        (byFact.get(q.fact) ?? byFact.set(q.fact, []).get(q.fact)).push(q);
    const heldAll = [], train = [];
    for (const [, xs] of byFact) {
        if (xs.length < 3) {
            train.push(...xs);
            continue;
        } // too few angles: all trained, not tested
        const pool = xs.filter((x) => !LOW_PRIORITY.includes(x.angle));
        const cand = pool.length ? pool : xs;
        const h = [...cand].sort((a, b) => hashN("h" + a.id) - hashN("h" + b.id))[0];
        heldAll.push(h);
        train.push(...xs.filter((x) => x !== h));
    }
    const byUnit = new Map();
    for (const h of heldAll)
        (byUnit.get(h.unit) ?? byUnit.set(h.unit, []).get(h.unit)).push(h);
    const evalSet = [];
    for (const [, xs] of byUnit)
        evalSet.push(...xs.sort((a, b) => hashN("e" + a.id) - hashN("e" + b.id)).slice(0, o.evalPerUnit));
    const row = (q, qq, tag) => ({ id: `${q.id}_${tag}`, confirmed: true, skill: "fact_angle", question_type: q.angle, guide_name: o.guide, page_ref: `Page ${q.pages[0] ?? 0}`, source: "harness-facts", topic: q.topic, unit: q.unit, fact: q.fact, messages: [{ role: "user", content: qq }, { role: "assistant", content: q.answer }] });
    const prio = (q) => (LOW_PRIORITY.includes(q.angle) ? 1 : 0) + hashN("c" + q.id) * 0.5;
    const capped = (xs, cap) => (xs.length * 2 <= cap ? xs : [...xs].sort((a, b) => prio(a) - prio(b)).slice(0, Math.floor(cap / 2)));
    const bigTrain = capped(train, o.qwenCap).flatMap((q) => [row(q, q.q1, "a"), row(q, q.q2, "b")]);
    const smallTrain = capped(train.filter((q) => SMALL_ANGLES.has(q.angle) && q.answer.length <= 200), o.smallCap).flatMap((q) => [row(q, q.q1, "a"), row(q, q.q2, "b")]);
    const valid = evalSet.map((q) => row(q, q.q1, "t"));
    const varied = evalSet.map((q) => ({ id: `${q.id}_v1`, base: `${q.id}_t`, kind: "valid", variant: 1, unit: q.unit, page: q.pages[0] ?? 0, topic: q.topic, question: q.q2, original: q.q1, reference: q.answer }));
    const qaV = good.map((q) => ({ question: q.q1, answer: q.answer, type: q.angle, topic: q.topic, unit: q.unit, pages: q.pages, by: q.writer, checkedBy: "swarm", verdict: "pass", score: 100, skill: "fact_angle" }));
    const jl = (xs) => xs.map((x) => JSON.stringify(x)).join("\n") + "\n";
    const small = o.outDir + "_small";
    mkdirSync(small, { recursive: true });
    for (const [d, tr] of [[o.outDir, bigTrain], [small, smallTrain]]) {
        writeFileSync(join(d, "sft_train.jsonl"), jl(tr));
        writeFileSync(join(d, "sft_valid.jsonl"), jl(valid));
        writeFileSync(join(d, "qa_verified.jsonl"), jl(qaV));
        writeFileSync(join(d, "varied_evalset.json"), JSON.stringify(varied, null, 1));
    }
    writeFileSync(join(o.outDir, "heldout_all.jsonl"), jl(heldAll.map((q) => row(q, q.q1, "t"))));
    const angleCount = (xs) => Object.fromEntries(ANGLES.map((a) => [a, xs.filter((x) => x.angle === a).length]));
    const stats = { sections: units.length, facts: facts.length, written: qas.length, verified: good.length, factsTested: heldAll.length, trainQuestions: train.length, bigRows: bigTrain.length, smallRows: smallTrain.length, evalQuestions: valid.length, trainAngles: angleCount(train), testAngles: angleCount(evalSet) };
    writeFileSync(join(o.outDir, "report.md"), `# Related-question dataset\n\nA test question is about a fact that is trained from other angles; the tested angle (both wordings) is never trained.\n\n\`\`\`json\n${JSON.stringify(stats, null, 1)}\n\`\`\`\n`);
    return stats;
}

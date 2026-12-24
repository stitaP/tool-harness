/**
 * dataset enrich: make a fine-tuning dataset richer without new facts.
 *   1. wordings  - every training question gets N differently worded versions with the SAME answer
 *   2. atomic    - long or multi-fact answers also get short single-fact questions written only from that answer
 * Held-out questions (sft_valid.jsonl) are never touched. Results are cached per batch so a stopped run resumes.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildAgents, runTasks, readResults } from "./qa.js";
import { reword } from "./questions.js";
const rows = (p) => (existsSync(p) ? readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const user = (r) => r.messages.find((m) => m.role === "user").content;
const asst = (r) => r.messages.find((m) => m.role === "assistant").content;
const words = (s) => new Set(s.toLowerCase().match(/[a-z0-9_]{3,}/g) ?? []);
const overlap = (a, b) => { const A = words(a), B = words(b); if (!A.size)
    return 0; let n = 0; for (const w of A)
    if (B.has(w))
        n++; return n / A.size; };
export async function enrich(cfg, o) {
    mkdirSync(join(o.outDir, "cache"), { recursive: true });
    const train = rows(join(o.dataDir, "sft_train.jsonl")), valid = rows(join(o.dataDir, "sft_valid.jsonl"));
    const heldQ = new Set(valid.map(user));
    const base = train.filter((r) => !heldQ.has(user(r)));
    const agents = buildAgents(cfg, o.agents, o.log);
    if (!agents.length)
        throw new Error("no usable swarm agents");
    const cached = (key) => { const p = join(o.outDir, "cache", key + ".json"); return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null; };
    const save = (key, v) => writeFileSync(join(o.outDir, "cache", key + ".json"), JSON.stringify(v));
    const tasks = [];
    const B = 10;
    for (let i = 0; i < base.length; i += B) {
        const batch = base.slice(i, i + B), key = `w_${i}`;
        if (cached(key))
            continue;
        tasks.push({ key, kind: "verify", allowed: agents.map((_, j) => agents[(i / B + j) % agents.length].name), run: async (a) => {
                const g = await reword(async (system, u) => (await a.prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: u }], temperature: 0.8, maxTokens: a.maxOut })).content ?? "", batch.map(user), o.wordings, o.log);
                if (!g.length)
                    throw new Error("no usable wordings");
                save(key, g);
            } });
    }
    const longRows = base.filter((r) => asst(r).length >= o.atomicMinChars);
    for (let i = 0; i < longRows.length; i += 4) {
        const batch = longRows.slice(i, i + 4), key = `a_${i}`;
        if (cached(key))
            continue;
        tasks.push({ key, kind: "verify", allowed: agents.map((_, j) => agents[(i / 4 + j) % agents.length].name), run: async (a) => {
                const system = `You split long answers from a software manual into short single-fact questions. For each item write up to ${o.atomicPer} questions that each ask ONE specific fact (a name, value, default, path, step, option or reason) found in the given ANSWER, with a short answer (1-2 sentences) that uses ONLY information stated in that ANSWER, copying its names and values exactly. Never add outside knowledge. Reply with ONLY JSON: {"results":[{"i":0,"pairs":[{"question":"...","answer":"..."}]}, ...]}`;
                const userMsg = batch.map((b, k) => `#${k}\nORIGINAL QUESTION: ${user(b)}\nANSWER: ${asst(b).slice(0, 2400)}`).join("\n\n---\n\n");
                const r = await a.prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: userMsg }], temperature: 0.3, maxTokens: a.maxOut });
                const res = readResults(r.content ?? "", batch.length, key);
                save(key, res.map((g) => ({ i: Number(g.i), pairs: Array.isArray(g.pairs) ? g.pairs.map((p) => ({ question: String(p.question ?? ""), answer: String(p.answer ?? "") })) : [] })));
            } });
    }
    o.log(`${tasks.length} batches to write (${base.length} questions, ${longRows.length} long answers)`);
    if (tasks.length)
        await runTasks(agents, tasks, 2, o.log);
    const out = [...base.map((r) => ({ ...r, variant: "original" }))];
    const seen = new Set(out.map((r) => user(r).toLowerCase().trim()));
    for (const q of heldQ)
        seen.add(q.toLowerCase().trim());
    let nW = 0, nA = 0, k = 0;
    const mk = (src, q, a, kind, n) => ({ id: `${src.id}_${kind}${n}`, confirmed: true, skill: src.skill, question_type: src.question_type, guide_name: src.guide_name, page_ref: src.page_ref, source: "harness-enrich", topic: src.topic, variant: kind, messages: [{ role: "user", content: q.trim() }, { role: "assistant", content: a }] });
    for (let i = 0; i < base.length; i += B) {
        for (const g of cached(`w_${i}`) ?? []) {
            const src = base[i + g.i];
            if (!src)
                continue;
            let n = 0;
            for (const v of g.variants) {
                const key = v.toLowerCase().trim();
                if (v.trim().length < 12 || seen.has(key) || overlap(user(src), v) > 0.97 && v.length === user(src).length)
                    continue;
                seen.add(key);
                out.push(mk(src, v, asst(src), "w", ++n));
                nW++;
            }
        }
    }
    for (let i = 0; i < longRows.length; i += 4) {
        for (const g of cached(`a_${i}`) ?? []) {
            const src = longRows[i + g.i];
            if (!src)
                continue;
            let n = 0;
            for (const p of g.pairs) {
                const key = p.question.toLowerCase().trim();
                if (p.question.trim().length < 12 || p.answer.trim().length < 8 || seen.has(key) || overlap(p.answer, asst(src)) < 0.7)
                    continue;
                seen.add(key);
                out.push(mk(src, p.question, p.answer.trim(), "a", ++n));
                nA++;
            }
        }
    }
    writeFileSync(join(o.outDir, "sft_train.jsonl"), out.map((r) => JSON.stringify(r)).join("\n") + "\n");
    writeFileSync(join(o.outDir, "sft_valid.jsonl"), valid.map((r) => JSON.stringify(r)).join("\n") + "\n");
    writeFileSync(join(o.outDir, "qa_verified.jsonl"), readFileSync(join(o.dataDir, "qa_verified.jsonl")));
    writeFileSync(join(o.outDir, "report.md"), `# Enriched dataset\n\n- original training pairs: ${base.length}\n- extra wordings of the same questions: ${nW}\n- single-fact questions from long answers: ${nA}\n- held-out questions (unchanged): ${valid.length}\n- total training rows: ${out.length}\n`);
    void k;
    return { train: out.length, wordings: nW, atomic: nA };
}

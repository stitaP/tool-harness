/**
 * dataset ascs-topic: a focused deep-dive on one ASCS topic (for example hierarchies) so its APIs get far more than the generic coverage.
 * Sources (chunked, never truncated): the FULL sections of the listed APIs, extra line ranges of the Developers guide that describe the concept,
 * and guide sections that mention the keyword (Modeler / Administrators / Analyst ...). Every chunk goes to an agent together with the compact
 * records of all topic APIs and writes:
 *   practical - tasks in plain words -> API choice and complete requests (several requests in one SOAP envelope when the task needs them)
 *   knowledge - closed-book questions and answers (concepts, rules, restrictions, how it works) from the chunk only
 * Code checks every request (known API, attributes/elements from that API's section, mandatory fields); a second agent checks every item
 * against the chunk. One fifth of the chunks is held out.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildAgents, runTasks, parseJson, readResults, splitPages, makeUnits } from "./qa.js";
import { makeChecker, envelope, hashN } from "./ascsqa.js";
const chunkText = (src, id, text, size = 3600) => {
    const out = [];
    let cur = "";
    let n = 0;
    for (const l of text.split("\n")) {
        if (cur.length + l.length > size && cur.length > size * 0.5) {
            out.push({ id: `${id}_${n++}`, src, text: cur });
            cur = "";
        }
        cur += l + "\n";
    }
    if (cur.trim().length > 200)
        out.push({ id: `${id}_${n}`, src, text: cur });
    return out;
};
export async function buildAscsTopic(cfg, o) {
    const cache = join(o.outDir, "cache");
    mkdirSync(cache, { recursive: true });
    const get = (k) => { const p = join(cache, k + ".json"); return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null; };
    const put = (k, v) => writeFileSync(join(cache, k + ".json"), JSON.stringify(v));
    const A = JSON.parse(readFileSync(o.registry, "utf8")).apis;
    const byName = new Map(A.map((a) => [a.name, a]));
    const { checkRequest, bad, camel } = makeChecker(A, byName);
    const topic = o.apis.map((n) => byName.get(n)).filter(Boolean);
    if (!topic.length)
        throw new Error("no topic APIs found in registry");
    const agents = buildAgents(cfg, o.agents, o.log);
    if (!agents.length)
        throw new Error("no usable swarm agents");
    const rot = (i, j = 0) => agents.map((_, k) => agents[(i + j + k) % agents.length].name);
    // ---- chunks
    const chunks = [];
    for (const a of topic)
        chunks.push(...chunkText(`API ${a.name}`, `api_${a.name}`, a.text));
    for (const r of o.ranges) {
        const m = r.match(/^(.*):(\d+)-(\d+)$/);
        if (!m)
            continue;
        const L = readFileSync(m[1], "utf8").split("\n");
        chunks.push(...chunkText(`${m[1].split("/").pop()} ${m[2]}-${m[3]}`, `rng_${m[2]}`, L.slice(Number(m[2]) - 1, Number(m[3])).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n")));
    }
    const kw = new RegExp(o.keyword, "gi");
    for (const f of o.docs) {
        const guide = f.split("/").pop().replace(/\.md$/, "");
        for (const u of makeUnits(splitPages(readFileSync(f, "utf8")), { min: 1200, max: 3400, prefix: guide.replace(/\W/g, "").slice(0, 8) }))
            if ((u.text.match(kw) ?? []).length >= 3)
                chunks.push({ id: u.id, src: `${guide} pages ${u.pages.join("-")}`, text: u.text });
    }
    o.log(`${chunks.length} chunks for ${topic.length} APIs`);
    const rec = (a) => `API ${a.name}: ${a.description.slice(0, 260)}\nPARAMETERS: ${a.params.slice(0, 14).map((p) => `${p.name}${p.mandatory ? "*" : ""}`).join(", ") || "(see examples)"}\nEXAMPLE: ${(a.examples[0]?.request ?? "").slice(0, 500)}`;
    const records = topic.map(rec).join("\n---\n");
    const CB = 1, tasks = [];
    chunks.forEach((c, i) => {
        const key = `c_${c.id}`;
        if (get(key))
            return;
        tasks.push({ key, kind: "gen", allowed: rot(i / CB), run: async (a) => {
                const system = `You build training data about ONE topic of the ASCS API of AnalyticServer (AS): ${o.keyword}. You get a text chunk from the product documentation and the records of the topic's APIs. Using ONLY the chunk and the records, write: (A) "practical": 1-5 different tasks in which a developer or modeler describes what they want in plain words with concrete names and values (NO API name in the task), with "alt" (same task, other wording), "apis" (API names in the order they are sent), "requests" (complete ASCS request elements in that order, 1-4 of them; only attributes, elements and values that appear in the chunk or the records; no placeholders, no "..."), and "why" (2-3 sentences: why these APIs and this order, what each request does). Use several requests only when the task really needs them (for example read the current levels, then change them). The session is already open: never use openSession. (B) "knowledge": 2-6 question/answer pairs a developer might ask closed-book about the concepts, rules, restrictions, options and behaviour in the chunk (two differently worded questions "qs" per answer, answer 120-450 characters, names the API or feature, no invented facts). If the chunk has nothing about the topic return empty lists. Reply with ONLY JSON: {"practical":[{"task":"...","alt":"...","apis":["a"],"requests":["<ascs:a .../>"],"why":"..."}],"knowledge":[{"qs":["q1","q2"],"answer":"..."}]}`;
                const r = await a.prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: `CHUNK (${c.src}):\n${c.text}\n\nTOPIC API RECORDS:\n${records}` }], temperature: 0.4, maxTokens: a.maxOut });
                const j = parseJson(r.content ?? "");
                if (!j || (!Array.isArray(j.practical) && !Array.isArray(j.knowledge)))
                    throw new Error("nothing parsed");
                put(key, { writer: a.name, ...j });
            } });
    });
    o.log(`${tasks.length} generation batches`);
    if (tasks.length)
        await runTasks(agents, tasks, 2, o.log);
    const items = [];
    const rej = {};
    const rj = (k) => (rej[k] = (rej[k] ?? 0) + 1);
    const nameFree = (q) => !camel(q).some((w) => byName.has(w));
    for (const c of chunks) {
        const x = get(`c_${c.id}`);
        if (!x)
            continue;
        const inText = new Set([...topic.map((a) => a.name), ...camel(c.text).filter((w) => byName.has(w))]);
        let n = 0;
        for (const t of Array.isArray(x.practical) ? x.practical : []) {
            const reqs = (Array.isArray(t.requests) ? t.requests : []).map((r) => String(r).trim()), apis = (Array.isArray(t.apis) ? t.apis : []).map(String), q = String(t.task ?? "").trim(), alt = String(t.alt ?? "").trim(), why = String(t.why ?? "").trim();
            if (!reqs.length || reqs.length > 4 || apis.length !== reqs.length || !apis.every((a) => inText.has(a)) || apis.includes("openSession") || q.length < 25 || alt.length < 20 || why.length < 40 || !nameFree(q) || !nameFree(alt) || reqs.some(bad)) {
                rj("p_form");
                continue;
            }
            const err = reqs.map((r, k) => checkRequest(apis[k], r)).find(Boolean);
            if (err) {
                rj("p_request");
                continue;
            }
            const xml = apis.length === 1 ? reqs[0] : envelope(reqs.join("\n"));
            items.push({ id: `${c.id}_p${n++}`, chunk: c.id, kind: "p", apis, qs: [q, alt], answer: `${why}\n\n${apis.length === 1 ? `Use ${apis[0]}.` : `Send the requests in this order, in one message: ${apis.join(", then ")}.`}\n\n\`\`\`xml\n${xml}\n\`\`\``, writer: x.writer, ctx: c.text.slice(0, 2600) });
        }
        for (const t of Array.isArray(x.knowledge) ? x.knowledge : []) {
            const qs = (Array.isArray(t.qs) ? t.qs : []).map(String).filter((q) => q.length > 15), ans = String(t.answer ?? "").trim();
            if (!qs.length || ans.length < 80 || camel(ans).some((w) => !byName.has(w) && !c.text.includes(w) && !records.includes(w))) {
                rj("k_form");
                continue;
            }
            items.push({ id: `${c.id}_k${n++}`, chunk: c.id, kind: "k", apis: [], qs, answer: ans, writer: x.writer, ctx: c.text.slice(0, 2600) });
        }
    }
    o.log(`${items.filter((i) => i.kind === "p").length} practical and ${items.filter((i) => i.kind === "k").length} knowledge items pass the code checks; rejected ${JSON.stringify(rej)}`);
    // ---- second agent checks every item against the chunk
    const VB = 4, tv = [];
    for (let i = 0; i < items.length; i += VB) {
        const batch = items.slice(i, i + VB), key = `v_${i}_${batch[0].id}`;
        if (get(key))
            continue;
        const writers = new Set(batch.map((b) => b.writer));
        tv.push({ key, kind: "verify", allowed: rot(i / VB, 3).filter((n) => !writers.has(n) || agents.length < 3), run: async (a) => {
                const system = `You check training items about the ASCS API against the documentation chunk. For each item decide whether the ANSWER is correct and supported by the chunk and the API records: right API(s) in a sensible order, attributes and values exactly as documented, nothing invented, and the question is answered. Reply with ONLY JSON: {"results":[{"i":0,"ok":true}]}`;
                const user = batch.map((b, k) => `#${k}\nCHUNK:\n${b.ctx}\nAPI RECORDS:\n${(b.apis.length ? b.apis.map((n) => byName.get(n)) : topic.slice(0, 4)).map(rec).join("\n---\n")}\nQUESTION: ${b.qs[0]}\nANSWER: ${b.answer}`).join("\n\n=====\n");
                const r = await a.prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: user }], temperature: 0, maxTokens: a.maxOut });
                const res = readResults(r.content ?? "", batch.length, key, (x) => x.ok !== true);
                put(key, res.map((x) => ({ i: Number(x.i), ok: x.ok === true })));
            } });
    }
    o.log(`${tv.length} verification batches`);
    if (tv.length)
        await runTasks(agents, tv, 2, o.log);
    const keep = [];
    let unchecked = 0;
    for (let i = 0; i < items.length; i += VB) {
        const batch = items.slice(i, i + VB), c = get(`v_${i}_${batch[0].id}`);
        if (!c) {
            unchecked += batch.length;
            continue;
        }
        const ok = new Set(c.filter((x) => x.ok).map((x) => x.i));
        batch.forEach((it, k) => ok.has(k) && keep.push(it));
    }
    o.log(`kept ${keep.length}/${items.length} (${unchecked} unchecked)`);
    // ---- split by chunk and write
    const row = (it, tag, q) => ({ id: `${it.id}_${tag}`, confirmed: true, skill: it.kind === "p" ? "ascs_practical" : "ascs_api", question_type: it.kind === "p" ? (it.apis.length > 1 ? "sequence" : "single") : "concept", guide_name: "Developers User Guide", page_ref: it.chunk, source: "harness-ascs-topic", topic: it.apis.join("+") || o.keyword, messages: [{ role: "user", content: q }, { role: "assistant", content: it.answer }] });
    const held = new Set(chunks.filter((c) => hashN("t" + c.id) < 0.2).map((c) => c.id));
    const tr = keep.filter((i) => !held.has(i.chunk)), te = keep.filter((i) => held.has(i.chunk));
    const jl = (xs) => xs.map((x) => JSON.stringify(x)).join("\n") + "\n";
    const train = tr.flatMap((it) => it.qs.map((q, k) => row(it, "q" + k, q))), valid = te.map((it) => row(it, "t", it.qs[0]));
    const varied = te.filter((it) => it.qs.length > 1).map((it) => ({ id: `${it.id}_v1`, base: `${it.id}_t`, kind: "valid", variant: 1, unit: it.chunk, page: 0, topic: it.apis.join("+") || o.keyword, question: it.qs[1], original: it.qs[0], reference: it.answer }));
    writeFileSync(join(o.outDir, "sft_train.jsonl"), jl(train));
    writeFileSync(join(o.outDir, "sft_valid.jsonl"), jl(valid));
    writeFileSync(join(o.outDir, "varied_evalset.json"), JSON.stringify(varied, null, 1));
    writeFileSync(join(o.outDir, "valid_apis.json"), JSON.stringify(te.filter((i) => i.kind === "p").map((it) => ({ id: `${it.id}_t`, apis: it.apis })), null, 1));
    const perApi = keep.filter((i) => i.kind === "p").flatMap((i) => i.apis).reduce((m, a) => ((m[a] = (m[a] ?? 0) + 1), m), {});
    const stats = { topic: o.keyword, topicApis: topic.map((a) => a.name), chunks: chunks.length, heldOutChunks: held.size, practicalTasks: keep.filter((i) => i.kind === "p").length, multiApi: keep.filter((i) => i.kind === "p" && i.apis.length > 1).length, knowledgeItems: keep.filter((i) => i.kind === "k").length, trainRows: train.length, testQuestions: valid.length, tasksPerApi: perApi, rejected: rej };
    writeFileSync(join(o.outDir, "report.md"), `# ASCS ${o.keyword} deep-dive dataset\n\nChunks of the full API sections, the concept sections and the guide procedures that mention ${o.keyword}; a fifth of the chunks is held out.\n\n\`\`\`json\n${JSON.stringify(stats, null, 1)}\n\`\`\`\n`);
    return stats;
}

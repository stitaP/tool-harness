// Admin Guide round 4 generation with the swarm. usage: MODE=q|pair|test SHARD=k/K [LIMIT=n] node scripts/gen_admin_r4.mjs
// q: 9 differently worded questions per fact. pair: 2 two-part questions per related fact pair. test: held-out questions from raw guide passages (other models than the training writers).
import fs from "node:fs";
const H = "/Users/prasu/Documents/GitHub/tool-harness/agent/dist/";
const { ConfigStore, resolveHome } = await import(H + "config.js");
const { buildAgents, runTasks, parseJson } = await import(H + "dataset/qa.js");
const D = "data/training/admin_guide/admin_guide_r4", M = process.env.MODE || "q", LIMIT = Number(process.env.LIMIT || 1e9);
const [SH, SK] = (process.env.SHARD || "0/1").split("/").map(Number);
const TAG = process.env.TAG || "", OFF = Number(process.env.OFFSET || 0); // TAG/OFFSET: a second, separate test from shifted passages
const out = `${D}/raw_${M}${TAG}_s${SH}.jsonl`;
const done = new Set(fs.readdirSync(D).filter(f => f.startsWith(`raw_${M}${TAG}_s`)).flatMap(f => fs.readFileSync(`${D}/${f}`, "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l).key)));
const reg = JSON.parse(fs.readFileSync(`${D}/registry.json`, "utf8"));
const clean = s => String(s ?? "").replace(/\s+/g, " ").trim();
let items = [], size = 5, system, show, take;
if (M === "q") {
  items = reg.map(f => ({ key: f.id, f }));
  system = `You write training questions about the AS (AnalyticServer) Administrators Guide. For each numbered FACT write 9 questions that this fact ALONE fully answers. Types, in this order:
1-4 "symptom": what an administrator experiences or wants, in everyday words, 1-2 sentences, ending in a question. NEVER use the names of the parameter, file, table, tool or feature in the fact; describe purpose or symptom instead, specifically enough that only this fact fits. Vary situation, role and vocabulary; do not reuse the fact's phrasing.
5 "other": same need as asked by someone coming from another product (Essbase, TM1, Kylin, SSAS, Oracle, MongoDB...), describing the need.
6 "why": why or what happens if. 7 "value": asks for the exact value, name, default, place or limit in the fact. 8 "short": a terse search-style query of 4-8 words. 9 "yesno": a yes/no question that states a common wrong or right assumption; add "lead":"Yes." or "Yes"/"No." as correct.
Never ask for something the fact does not state. Correct English. JSON only: {"results":[{"i":0,"questions":[{"t":"symptom","q":"..."},...,{"t":"yesno","q":"...","lead":"No."}]}]}`;
  show = (x, k) => `#${k}\nSECTION: ${x.f.section}\nFACT: ${x.f.fact}`;
  take = (x, g) => { const qs = (g.questions || []).map(z => ({ t: clean(z.t), q: clean(z.q), lead: clean(z.lead) })).filter(z => z.q.split(" ").length >= 3); return qs.length >= 6 ? { questions: qs } : null; };
} else if (M === "pair") {
  for (let i = 0; i + 1 < reg.length; i++) { const a = reg[i], b = reg[i + 1]; if (a.section === b.section && a.fact.length + b.fact.length <= 520) items.push({ key: `${a.id}+${b.id}`, a, b }); }
  system = `You write training questions about the AS (AnalyticServer) Administrators Guide. For each numbered pair of FACTS write 2 natural questions from an administrator that need BOTH facts for a full answer (for example "which setting ... and what is its default", "what causes this and where do I see it"). One describes a symptom or goal without naming the parameter, file or feature; the other may name it. Do not ask for anything the facts do not state. If the two facts cannot be combined naturally, return an empty list for that pair. JSON only: {"results":[{"i":0,"questions":[{"t":"pair","q":"..."}]}]}`;
  show = (x, k) => `#${k}\nSECTION: ${x.a.section}\nFACT A: ${x.a.fact}\nFACT B: ${x.b.fact}`;
  take = (x, g) => ({ questions: (g.questions || []).map(z => ({ t: "pair", q: clean(z.q) })).filter(z => z.q.split(" ").length >= 6) });
} else {
  size = 3;
  const L = fs.readFileSync(`${D}/source/Administrators User Guide.md`, "utf8").split("\n");
  const start = 400 + OFF, n = 330, step = Math.floor((L.length - start - 30) / n), types = ["scenario", "troubleshoot", "default", "howto", "why", "scenario", "location", "option", "troubleshoot", "compare"];
  for (let i = 0; i < n; i++) { const s = start + i * step, p = L.slice(s, s + 28).join("\n"); if (p.replace(/[^A-Za-z ]/g, "").split(/\s+/).length >= 90) items.push({ key: `L${s + 1}`, line: s + 1, p, type: types[i % types.length] }); }
  system = `You are an independent examiner writing a closed-book exam on the AS (AnalyticServer) Administrators Guide. For each numbered PASSAGE write ONE exam question of the requested TYPE about a useful administrator fact stated in it. The question must stand alone (no "the passage", no "this section"), be specific enough to have exactly one correct answer, and for scenario/troubleshoot types describe the situation in everyday words without naming the parameter or feature that is the answer. Give a one or two sentence reference answer, 1 or 2 key_facts (each a list of accepted SHORT strings copied exactly from the passage, such as a name, value or 1-3 word phrase, that any correct answer must contain and that do NOT appear in the question), and the exact quote from the passage that proves it. If the passage is only a table of contents, sample output or code, return "skip":true. JSON only: {"results":[{"i":0,"question":"...","reference":"...","key_facts":[["..."]],"quote":"..."}]}`;
  show = (x, k) => `#${k}\nTYPE: ${x.type}\nPASSAGE:\n${x.p}`;
  take = (x, g) => g.skip ? { skip: true } : g.question && Array.isArray(g.key_facts) ? { line: x.line, type: x.type, question: clean(g.question), reference: clean(g.reference), key_facts: g.key_facts, quote: clean(g.quote) } : null;
}
const todo = items.filter((x, i) => i % SK === SH && !done.has(x.key)).slice(0, LIMIT);
const names = process.env.AGENTS ? process.env.AGENTS.split(",") : M === "test" ? ["glm", "minimax"] : ["lightning"];
const agents = buildAgents(new ConfigStore(resolveHome("swarm")), names, s => console.log(s));
const tasks = [];
for (let i = 0; i < todo.length; i += size) {
  const batch = todo.slice(i, i + size);
  tasks.push({ key: `${M}_${i}`, kind: M, allowed: agents.map((_, j) => agents[(i / size + j) % agents.length].name), run: async a => {
    const r = await a.prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: batch.map(show).join("\n\n") }], temperature: M === "test" ? 0.6 : 0.9, maxTokens: a.maxOut });
    const res = parseJson(r.content ?? "")?.results ?? []; let ok = 0;
    for (const g of res) { const x = batch[Number(g.i)], t = x && take(x, g); if (t) { fs.appendFileSync(out, JSON.stringify({ key: x.key, by: a.name, ...t }) + "\n"); ok++; } }
    if (!ok) throw new Error("nothing usable parsed");
  } });
}
console.log(`${M} shard ${SH}/${SK}: ${todo.length} of ${items.length} items to do`);
await runTasks(agents, tasks, Number(process.env.PER || 2), s => console.log(s));

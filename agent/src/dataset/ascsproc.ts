/**
 * dataset ascs-proc: practical dataset made from the guides' PROCEDURES.
 * Every step an administrator or modeler does in AS Modeling Studio / Admin Console is carried out by ASCS requests underneath.
 * For each procedure section (Modeler, Administrators, Analyst, PlasmaStudio guides) an agent maps the steps to the API records that
 * fit best (records are retrieved by word overlap, so the agent never invents an API) and writes tasks:
 *   task  - an operator who wants the same result by sending ASCS requests
 *   gui   - the same operation asked as the guide describes it ("How do I ... in AS Modeling Studio / which requests does it send?")
 * with the ordered APIs and the complete requests (several requests in one SOAP envelope when the procedure needs several).
 * Code checks every request (known API, attributes and elements from that API's section, mandatory fields), a second agent checks the
 * mapping against the procedure text. One fifth of the procedures are held out.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ConfigStore } from "../config.js";
import { buildAgents, runTasks, parseJson, readResults, splitPages, makeUnits, type Task, type Unit } from "./qa.js";
import { makeChecker, envelope, hashN, type Api } from "./ascsqa.js";

const STEP = /^(?:[•▪\-]|\d+\.|[a-z]\.)?\s*(?:In |From |On )?(?:[A-Za-z ,>]{0,40}?)?\b(Click|Select|Enter|Right-click|Open|Go to|Choose|Specify|Navigate|Type|Check|Clear|Expand|Double-click|Press|Provide|Set|Add|Remove|Drag|Save|Lock|Unlock)\b/;
const words = (s: string) => (s.toLowerCase().replace(/([a-z])([A-Z])/g, "$1 $2").match(/[a-z]{3,}/g) ?? []);

export async function buildAscsProc(cfg: ConfigStore, o: { registry: string; docs: string[]; outDir: string; agents?: string[]; log: (s: string) => void }): Promise<any> {
  const cache = join(o.outDir, "cache"); mkdirSync(cache, { recursive: true });
  const get = (k: string): any | null => { const p = join(cache, k + ".json"); return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null; };
  const put = (k: string, v: any) => writeFileSync(join(cache, k + ".json"), JSON.stringify(v));
  const A: Api[] = JSON.parse(readFileSync(o.registry, "utf8")).apis; const byName = new Map(A.map((a) => [a.name, a])); const { checkRequest, bad, camel } = makeChecker(A, byName);
  const agents = buildAgents(cfg, o.agents, o.log); if (!agents.length) throw new Error("no usable swarm agents");
  const rot = (i: number, j = 0) => agents.map((_, k) => agents[(i + j + k) % agents.length].name);

  // ---- API retrieval by word overlap (idf weighted)
  const docs = A.filter((a) => a.examples.length).map((a) => ({ a, w: new Set(words(a.name + " " + a.name + " " + a.description + " " + a.group)) }));
  const df = new Map<string, number>(); for (const d of docs) for (const w of d.w) df.set(w, (df.get(w) ?? 0) + 1);
  const idf = (w: string) => Math.log(1 + docs.length / (df.get(w) ?? docs.length));
  const retrieve = (text: string, k: number): Api[] => { const tf = new Map<string, number>(); for (const w of words(text)) tf.set(w, (tf.get(w) ?? 0) + 1);
    return docs.map((d) => ({ a: d.a, s: [...d.w].reduce((x, w) => x + (tf.has(w) ? idf(w) * (1 + Math.log(tf.get(w)!)) : 0), 0) / Math.sqrt(d.w.size) })).sort((x, y) => y.s - x.s).slice(0, k).map((x) => x.a); };

  // ---- procedure units
  const units: (Unit & { guide: string })[] = [];
  for (const f of o.docs) { const md = readFileSync(f, "utf8"); const guide = f.split("/").pop()!.replace(/\.md$/, "").replace(/_/g, " ");
    for (const u of makeUnits(splitPages(md), { min: 900, max: 2600, prefix: guide.replace(/\W/g, "").slice(0, 8) })) { const steps = u.text.split("\n").filter((l) => STEP.test(l)).length; if (steps >= 2) units.push({ ...u, guide }); } }
  o.log(`${units.length} procedure sections from ${o.docs.length} guides`);
  const rec = (a: Api) => `API ${a.name}: ${a.description.slice(0, 300)}\nPARAMETERS: ${a.params.slice(0, 12).map((p) => `${p.name}${p.mandatory ? "*" : ""}`).join(", ") || "(see example)"}\nEXAMPLE: ${(a.examples[0]?.request ?? "").slice(0, 700)}`;

  const UB = 2, tasks: Task[] = []; const cand = new Map<string, Api[]>();
  for (let i = 0; i < units.length; i += UB) { const batch = units.slice(i, i + UB), key = `u_${i}`; batch.forEach((u) => cand.set(u.id, retrieve(u.text, 10))); if (get(key)) continue;
    tasks.push({ key, kind: "gen", allowed: rot(i / UB), run: async (a) => {
      const system = `AS Modeling Studio and the Admin Console carry out each action of a documented procedure by sending ASCS requests (SOAP) to AnalyticServer. You get procedure sections from the product guides and a list of candidate ASCS API records for each. Write tasks ONLY where the procedure's operation clearly corresponds to one or more of the candidate APIs; skip a section (empty list) when nothing fits. For each task write: "task" - a developer or operator who wants this result by sending ASCS requests, in plain words with concrete names and values, without any API name; "alt" - the same, worded differently; "gui" - the question as a Studio user asks it ("How do I ... in AS Modeling Studio, and which ASCS requests does it send?"); "apis" - the API names in the order they are sent; "requests" - the complete ASCS request elements in that order (only attributes, elements and values that appear in the API records or the procedure; no placeholders); "why" - 2-3 sentences mapping each procedure step to its request. Use only candidate APIs. A task may need one request or several (2-4) in one message; the session is already open, so never include openSession. Write 2 to 4 different tasks per section when several operations fit (different APIs or options). Reply with ONLY JSON: {"results":[{"section":0,"tasks":[{"task":"...","alt":"...","gui":"...","apis":["a"],"requests":["<ascs:a .../>"],"why":"..."}]}]}`;
      const user = batch.map((u, k) => `SECTION ${k} (${u.guide}, ${u.title})\n${u.text.slice(0, 2600)}\n\nCANDIDATE APIS:\n${cand.get(u.id)!.map(rec).join("\n---\n")}`).join("\n\n=====\n");
      const r = await a.prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: user }], temperature: 0.4, maxTokens: a.maxOut });
      const res: any[] = parseJson(r.content ?? "")?.results; if (!Array.isArray(res)) throw new Error("no tasks parsed"); put(key, { writer: a.name, res });
    } }); }
  o.log(`${tasks.length} generation batches`); if (tasks.length) await runTasks(agents, tasks, 2, o.log);

  // ---- collect and check in code
  interface Item { id: string; unit: string; guide: string; apis: string[]; q: string; alt: string; gui: string; answer: string; writer: string; ctx: string }
  const items: Item[] = []; const rej: Record<string, number> = {}; const rj = (k: string) => (rej[k] = (rej[k] ?? 0) + 1); const nameFree = (q: string) => !camel(q).some((w) => byName.has(w));
  for (let i = 0; i < units.length; i += UB) { const c = get(`u_${i}`); if (!c) continue; const batch = units.slice(i, i + UB);
    for (const x of c.res) { const u = batch[Number(x.section)]; if (!u || !Array.isArray(x.tasks)) continue; let n = 0; const ok = new Set(cand.get(u.id)!.map((a) => a.name));
      for (const t of x.tasks) { const reqs: string[] = (Array.isArray(t.requests) ? t.requests : []).map((r: any) => String(r).trim()), apis: string[] = (Array.isArray(t.apis) ? t.apis : []).map(String), q = String(t.task ?? "").trim(), alt = String(t.alt ?? "").trim(), gui = String(t.gui ?? "").trim(), why = String(t.why ?? "").trim();
        if (!reqs.length || reqs.length > 4 || apis.length !== reqs.length || !apis.every((a) => ok.has(a)) || q.length < 25 || gui.length < 25 || why.length < 40 || !nameFree(q) || !nameFree(alt) || reqs.some(bad) || apis.includes("openSession")) { rj("form"); continue; }
        const err = reqs.map((r, k) => checkRequest(apis[k], r)).find(Boolean); if (err) { rj("request"); continue; }
        const xml = apis.length === 1 ? reqs[0] : envelope(reqs.join("\n"));
        const answer = `${why}\n\n${apis.length === 1 ? `Use ${apis[0]}.` : `Send the requests in this order, in one message: ${apis.join(", then ")}.`}\n\n\`\`\`xml\n${xml}\n\`\`\``;
        items.push({ id: `${u.id}_${n++}`, unit: u.id, guide: u.guide, apis, q, alt, gui, answer, writer: c.writer, ctx: u.text.slice(0, 2200) }); } } }
  o.log(`${items.length} tasks pass the code checks; rejected ${JSON.stringify(rej)}`);

  // ---- second agent checks the mapping
  const VB = 4, tv: Task[] = [];
  for (let i = 0; i < items.length; i += VB) { const batch = items.slice(i, i + VB), key = `v_${i}`; if (get(key)) continue; const writers = new Set(batch.map((b) => b.writer));
    tv.push({ key, kind: "verify", allowed: rot(i / VB, 3).filter((n) => !writers.has(n) || agents.length < 3), run: async (a) => {
      const system = `You check whether ASCS requests carry out a documented procedure. For each item decide whether the ANSWER is correct: the procedure's operation really is what the listed requests do, the APIs are the right ones and in a sensible order, the attributes and values are used as the API records describe, and the explanation matches the procedure steps. Reply with ONLY JSON: {"results":[{"i":0,"ok":true}]}`;
      const user = batch.map((b, k) => `#${k}\nPROCEDURE (${b.guide}):\n${b.ctx}\nAPI RECORDS:\n${b.apis.map((n) => rec(byName.get(n)!)).join("\n---\n")}\nTASK: ${b.q}\nANSWER: ${b.answer}`).join("\n\n=====\n");
      const r = await a.prov.chat({ messages: [{ role: "system", content: system }, { role: "user", content: user }], temperature: 0, maxTokens: a.maxOut });
      const res = readResults(r.content ?? "", batch.length, key, (x) => x.ok !== true); put(key, res.map((x) => ({ i: Number(x.i), ok: x.ok === true })));
    } }); }
  o.log(`${tv.length} verification batches`); if (tv.length) await runTasks(agents, tv, 2, o.log);
  const keep: Item[] = []; let unchecked = 0;
  for (let i = 0; i < items.length; i += VB) { const c = get(`v_${i}`); if (!c) { unchecked += Math.min(VB, items.length - i); continue; } const ok = new Set(c.filter((x: any) => x.ok).map((x: any) => x.i)); items.slice(i, i + VB).forEach((it, k) => ok.has(k) && keep.push(it)); }
  o.log(`kept ${keep.length}/${items.length} (${unchecked} unchecked)`);

  // ---- split by procedure section and write
  const row = (it: Item, tag: string, q: string) => ({ id: `${it.id}_${tag}`, confirmed: true, skill: "ascs_procedure", question_type: it.apis.length > 1 ? "sequence" : "single", guide_name: it.guide, page_ref: it.unit, source: "harness-ascs-proc", topic: it.apis.join("+"), messages: [{ role: "user", content: q }, { role: "assistant", content: it.answer }] });
  const held = new Set(units.filter((u) => hashN("t" + u.id) < 0.2).map((u) => u.id)); const tr = keep.filter((i) => !held.has(i.unit)), te = keep.filter((i) => held.has(i.unit));
  const jl = (xs: any[]) => xs.map((x) => JSON.stringify(x)).join("\n") + "\n";
  const train = tr.flatMap((it) => [row(it, "a", it.q), row(it, "b", it.alt), row(it, "g", it.gui)]), valid = te.map((it) => row(it, "t", it.q));
  const varied = te.map((it) => ({ id: `${it.id}_v1`, base: `${it.id}_t`, kind: "valid", variant: 1, unit: it.unit, page: 0, topic: it.apis.join("+"), question: it.gui, original: it.q, reference: it.answer }));
  writeFileSync(join(o.outDir, "sft_train.jsonl"), jl(train)); writeFileSync(join(o.outDir, "sft_valid.jsonl"), jl(valid)); writeFileSync(join(o.outDir, "varied_evalset.json"), JSON.stringify(varied, null, 1));
  writeFileSync(join(o.outDir, "valid_apis.json"), JSON.stringify(te.map((it) => ({ id: `${it.id}_t`, apis: it.apis })), null, 1));
  const byGuide = keep.reduce((m: Record<string, number>, i) => ((m[i.guide] = (m[i.guide] ?? 0) + 1), m), {});
  const stats = { procedureSections: units.length, tasks: keep.length, trainRows: train.length, testQuestions: valid.length, heldOutSections: held.size, singleApi: keep.filter((i) => i.apis.length === 1).length, multiApi: keep.filter((i) => i.apis.length > 1).length, byGuide, apisCovered: new Set(keep.flatMap((i) => i.apis)).size, rejected: rej };
  writeFileSync(join(o.outDir, "report.md"), `# ASCS procedure dataset\n\nProcedures from the guides mapped to the ASCS requests that carry them out. A fifth of the sections is held out.\n\n\`\`\`json\n${JSON.stringify(stats, null, 1)}\n\`\`\`\n`);
  return stats;
}

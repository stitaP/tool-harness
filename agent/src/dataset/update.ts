/**
 * Diff-aware dataset update: when the manual changes, rebuild only what changed.
 *
 *   same     the text of a section is identical (even if its page numbers moved)  → its fact-checked pairs are carried over
 *   revised  a section changed                                                     → its old pairs are RE-CHECKED against the new text
 *                                                                                    (still true: kept, changed fact: answer rewritten, no longer true: dropped),
 *                                                                                    and new pairs are written for what is new
 *   new      a section that did not exist                                          → full generation, as in a first run
 *   removed  a section that is gone                                                → its pairs are dropped
 *
 * Held-out questions stay held-out, so a score before and after the update is comparable. Output is a complete, ready-to-train
 * dataset directory plus changes.md (what changed, which answers were rewritten) and changed_units.json (used by the
 * fine-tuning loop to report a separate score for the changed parts).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ConfigStore } from "../config.js";
import {
  splitPages, makeUnits, unitHash, readUnits, writeUnits, buildManifest, writeDataset, splitKeepingValid, acceptPair, buildAgents, runTasks,
  genPrompt, verifyPrompt, parsePairs, parseJson, dedupe, similar, classifySkill, targetPairs, ANGLES, VOCAB_ANGLE,
  type Unit, type Pair, type VerifiedPair, type Task,
} from "./qa.js";
import { resolve } from "node:path";
import { lessonsPromptText } from "../finetune/analyze.js";

// ───────────────────────── pure: compare two versions of the manual ─────────────────────────

const tokenSet = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9_\s.-]/g, " ").split(/\s+/).filter((w) => w.length > 3));
export function overlap(a: string, b: string): number {
  const x = tokenSet(a), y = tokenSet(b);
  if (!x.size || !y.size) return 0;
  let n = 0; for (const t of x) if (y.has(t)) n++;
  return n / (x.size + y.size - n);
}

export interface UnitDiff {
  same: { old: Unit; now: Unit }[];
  revised: { old: Unit; now: Unit; similarity: number }[];
  added: Unit[];
  removed: Unit[];
}

/** Match new sections to old ones: first by identical text (page-shift proof), then by best similarity. */
export function diffUnits(oldUnits: Unit[], newUnits: Unit[], minSimilarity = 0.35): UnitDiff {
  const oldLeft = new Set(oldUnits.map((u) => u.id)), byOld = new Map(oldUnits.map((u) => [u.id, u]));
  const same: UnitDiff["same"] = [], rest: Unit[] = [];
  const byHash = new Map<string, Unit[]>();
  for (const u of oldUnits) (byHash.get(unitHash(u)) ?? byHash.set(unitHash(u), []).get(unitHash(u))!).push(u);
  for (const n of newUnits) {
    const cand = (byHash.get(unitHash(n)) ?? []).find((o) => oldLeft.has(o.id));
    if (cand) { oldLeft.delete(cand.id); same.push({ old: cand, now: n }); } else rest.push(n);
  }
  const pairs: { o: Unit; n: Unit; s: number }[] = [];
  for (const n of rest) for (const id of oldLeft) { const o = byOld.get(id)!; const s = overlap(o.text, n.text); if (s >= minSimilarity) pairs.push({ o, n, s }); }
  pairs.sort((a, b) => b.s - a.s);
  const usedNew = new Set<string>(), revised: UnitDiff["revised"] = [];
  for (const p of pairs) {
    if (!oldLeft.has(p.o.id) || usedNew.has(p.n.id)) continue;
    oldLeft.delete(p.o.id); usedNew.add(p.n.id); revised.push({ old: p.o, now: p.n, similarity: Math.round(p.s * 100) / 100 });
  }
  return { same, revised, added: rest.filter((n) => !usedNew.has(n.id)), removed: [...oldLeft].map((id) => byOld.get(id)!) };
}

// ───────────────────────── the update run ─────────────────────────

export interface UpdateOpts {
  newDoc: string; baseDir: string; outDir: string; oldDoc?: string; guideName: string; docName: string;
  agents?: string[]; parallelPerAgent?: number; from?: number; passesNew?: number; vocab?: boolean; minScore?: number; noSystemRatio?: number;
  grounded?: number; abstain?: number; groundChars?: number; lessons?: string; dryRun?: boolean; log?: (s: string) => void;
}

const readJsonl = <T = any>(p: string): T[] => existsSync(p) ? readFileSync(p, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l)) : [];
const userText = (r: any): string => r.messages.find((m: any) => m.role === "user")?.content ?? "";

export async function runQaUpdate(cfg: ConfigStore, o: UpdateOpts): Promise<Record<string, unknown>> {
  const log = o.log ?? ((s: string) => console.log(s));
  const base = o.baseDir, out = o.outDir;
  if (resolveSame(base, out)) throw new Error("--out must be a new folder, not the base dataset: the base stays as the previous version");
  mkdirSync(out, { recursive: true });

  // the previous version's sections: stored with the dataset, or rebuilt from the old manual
  let oldUnits = readUnits(base);
  if (!oldUnits) {
    if (!o.oldDoc) throw new Error(`${base} has no units.jsonl (made before updates existed). Pass --old-doc <the manual that dataset was made from>, or run: harness dataset snapshot <that manual> --out ${base}`);
    oldUnits = makeUnits(splitPages(readFileSync(o.oldDoc, "utf8")), { from: o.from, prefix: "m" });
    log(`rebuilt ${oldUnits.length} sections from the old manual`);
  }
  const newUnits = makeUnits(splitPages(readFileSync(o.newDoc, "utf8")), { from: o.from, prefix: "m" });
  const diff = diffUnits(oldUnits, newUnits);
  log(`old manual: ${oldUnits.length} sections, new manual: ${newUnits.length} sections`);
  log(`  unchanged ${diff.same.length} · revised ${diff.revised.length} · new ${diff.added.length} · removed ${diff.removed.length}`);

  const baseRows = readJsonl<VerifiedPair>(join(base, "qa_verified.jsonl"));
  const keepValid = new Set(readJsonl(join(base, "sft_valid.jsonl")).map(userText));
  const pairsOf = (id: string) => baseRows.filter((r) => r.unit === id);
  const nOldPairsRevised = diff.revised.reduce((s, r) => s + pairsOf(r.old.id).length, 0);
  log(`pairs: ${baseRows.length} before; ${nOldPairsRevised} sit in revised sections and will be re-checked`);
  const calls = Math.ceil(nOldPairsRevised / 12) + diff.revised.length * 2 + diff.added.length * ((o.passesNew ?? 2) + (o.vocab ? 1 : 0)) * 2;
  log(`about ${calls} swarm calls needed (a full rebuild would need ~${newUnits.length * 6})`);
  if (o.dryRun) return { dryRun: true, unchanged: diff.same.length, revised: diff.revised.length, added: diff.added.length, removed: diff.removed.length, approxCalls: calls };

  const agents = buildAgents(cfg, o.agents, log);
  if (!agents.length) throw new Error("no usable agents");
  const names = agents.map((a) => a.name);
  const per = Math.max(1, o.parallelPerAgent ?? 2), minScore = o.minScore ?? 4;
  let lessonsText = "";
  if (o.lessons && existsSync(o.lessons)) { try { lessonsText = lessonsPromptText(JSON.parse(readFileSync(o.lessons, "utf8"))); } catch { /* ignore */ } }

  const cacheDir = join(out, "cache"); mkdirSync(cacheDir, { recursive: true });
  const cfile = (k: string) => join(cacheDir, k.replace(/[^\w.-]/g, "_") + ".json");
  const cget = (k: string, u: Unit) => { const f = cfile(k); if (!existsSync(f)) return null; const e = JSON.parse(readFileSync(f, "utf8")); return e.h === unitHash(u) ? e : null; };
  const cput = (k: string, u: Unit, v: object) => writeFileSync(cfile(k), JSON.stringify({ ...v, h: unitHash(u) }));
  const rank = (i: number) => names.map((_, j) => names[(i + j) % names.length]);

  // ── 1. carried over unchanged
  const accepted: VerifiedPair[] = [];
  for (const s of diff.same) for (const r of pairsOf(s.old.id)) accepted.push({ ...r, unit: s.now.id, pages: s.now.pages });

  // ── 2. revised sections: re-check the old pairs against the new text, then add what is new
  const rewritten: { unit: string; question: string; before: string; after: string }[] = [];
  const dropped: { unit: string; question: string; why: string }[] = [];
  const revisedKept = new Map<string, VerifiedPair[]>();
  const tasks: Task[] = [];
  diff.revised.forEach((rv, ui) => {
    const old = pairsOf(rv.old.id);
    for (let c = 0; c * 12 < old.length; c++) {
      const chunk = old.slice(c * 12, c * 12 + 12), key = `recheck_${rv.now.id}_${c}`;
      if (cget(key, rv.now)) continue;
      tasks.push({ key, kind: "verify", allowed: rank(ui + c), run: async (a) => {
        const p = verifyPrompt(rv.now, chunk);
        const r = await a.prov.chat({ messages: [{ role: "system", content: p.system }, { role: "user", content: p.user }], temperature: 0.1, maxTokens: a.maxOut });
        const j = parseJson(r.content ?? ""); const results: any[] = Array.isArray(j?.results) ? j.results : [];
        if (!results.length) throw new Error("no verdicts parsed");
        cput(key, rv.now, { checkedBy: a.name, results });
      } });
    }
    const gkey = `gennew_${rv.now.id}`;
    if (!cget(gkey, rv.now)) tasks.push({ key: gkey, kind: "gen", allowed: rank(ui + 1), run: async (a) => {
      const existing = old.map((p) => p.question).slice(0, 60);
      const extra = `\nREVISION: this excerpt is a revised version of a section that already has training questions. Write questions ONLY about content that is new or changed, or not yet covered by the existing questions below. Do not repeat them.\nEXISTING QUESTIONS:\n${existing.map((q) => "- " + q).join("\n")}\n${lessonsText}`;
      const p = genPrompt(rv.now, ANGLES[ui % ANGLES.length], Math.max(4, Math.round(targetPairs(rv.now.text.length) * 0.6)), o.docName, extra);
      const r = await a.prov.chat({ messages: [{ role: "system", content: p.system }, { role: "user", content: p.user }], temperature: 0.6, maxTokens: a.maxOut });
      const pairs = parsePairs(r.content ?? ""); if (!pairs.length) throw new Error("no pairs parsed");
      cput(gkey, rv.now, { agent: a.name, pairs });
    } });
  });

  // ── 3. brand-new sections: normal generation passes (+ vocabulary pass)
  const angles = [...ANGLES.slice(0, Math.max(1, Math.min(o.passesNew ?? 2, ANGLES.length))), ...(o.vocab ? [VOCAB_ANGLE] : [])];
  diff.added.forEach((u, ui) => angles.forEach((angle, k) => {
    const key = `gen_${u.id}_a${k}`;
    if (cget(key, u)) return;
    tasks.push({ key, kind: "gen", allowed: rank(ui + k), run: async (a) => {
      const p = genPrompt(u, angle, targetPairs(u.text.length), o.docName, lessonsText);
      const r = await a.prov.chat({ messages: [{ role: "system", content: p.system }, { role: "user", content: p.user }], temperature: 0.6, maxTokens: a.maxOut });
      const pairs = parsePairs(r.content ?? ""); if (!pairs.length) throw new Error("no pairs parsed");
      cput(key, u, { agent: a.name, pairs });
    } });
  }));
  log(`phase 1: ${tasks.length} calls (re-checking old pairs, writing pairs for new content)`);
  await runTasks(agents, tasks, per, log);

  // ── 4. fact-check the newly written pairs with a different agent
  const toCheck: { u: Unit; key: string; agent: string; pairs: Pair[] }[] = [];
  for (const rv of diff.revised) { const g = cget(`gennew_${rv.now.id}`, rv.now); if (g) toCheck.push({ u: rv.now, key: `vnew_${rv.now.id}`, agent: g.agent, pairs: g.pairs }); }
  diff.added.forEach((u) => angles.forEach((_, k) => { const g = cget(`gen_${u.id}_a${k}`, u); if (g) toCheck.push({ u, key: `ver_${u.id}_a${k}`, agent: g.agent, pairs: g.pairs }); }));
  const vtasks: Task[] = [];
  toCheck.forEach((c, i) => {
    if (cget(c.key, c.u)) return;
    const others = names.filter((n) => n !== c.agent);
    vtasks.push({ key: c.key, kind: "verify", allowed: (others.length ? others : names).map((_, j, arr) => arr[(i + j) % arr.length]), run: async (a) => {
      const p = verifyPrompt(c.u, c.pairs);
      const r = await a.prov.chat({ messages: [{ role: "system", content: p.system }, { role: "user", content: p.user }], temperature: 0.1, maxTokens: a.maxOut });
      const j = parseJson(r.content ?? ""); const results: any[] = Array.isArray(j?.results) ? j.results : [];
      if (!results.length) throw new Error("no verdicts parsed");
      cput(c.key, c.u, { genAgent: c.agent, checkedBy: a.name, results });
    } });
  });
  log(`phase 2: ${vtasks.length} fact-check calls`);
  await runTasks(agents, vtasks, per, log);

  // ── 5. assemble
  let kept = 0, fixed = 0, droppedN = 0, addedN = 0;
  for (const rv of diff.revised) {
    const old = pairsOf(rv.old.id); const rows: VerifiedPair[] = [];
    for (let c = 0; c * 12 < old.length; c++) {
      const e = cget(`recheck_${rv.now.id}_${c}`, rv.now); const chunk = old.slice(c * 12, c * 12 + 12);
      if (!e) { chunk.forEach((p) => dropped.push({ unit: rv.now.id, question: p.question, why: "could not be re-checked" })); droppedN += chunk.length; continue; }
      const byIdx = new Map<number, any>(e.results.map((r: any) => [Number(r.i), r]));
      chunk.forEach((p, i) => {
        const a = acceptPair(p, byIdx.get(i), minScore, 2);
        if (!a.pair) { dropped.push({ unit: rv.now.id, question: p.question, why: a.why! }); droppedN++; return; }
        if (a.verdict === "fix" && a.pair.answer !== p.answer) { rewritten.push({ unit: rv.now.id, question: p.question, before: p.answer, after: a.pair.answer }); fixed++; } else kept++;
        rows.push({ ...p, ...a.pair, unit: rv.now.id, pages: rv.now.pages, checkedBy: e.checkedBy, verdict: "pass", score: a.score ?? p.score });
      });
    }
    revisedKept.set(rv.now.id, rows);
  }
  const addNew = (u: Unit, genKey: string, verKey: string, into: VerifiedPair[]) => {
    const g = cget(genKey, u), v = cget(verKey, u); if (!g || !v) return;
    const byIdx = new Map<number, any>(v.results.map((r: any) => [Number(r.i), r]));
    g.pairs.forEach((p: Pair, i: number) => { const a = acceptPair(p, byIdx.get(i), minScore); if (a.pair) into.push({ ...a.pair, unit: u.id, pages: u.pages, by: g.agent, checkedBy: v.checkedBy, verdict: a.verdict!, score: a.score!, skill: classifySkill(u.text) }); });
  };
  for (const rv of diff.revised) {
    const rows = revisedKept.get(rv.now.id) ?? []; const fresh1: VerifiedPair[] = [];
    addNew(rv.now, `gennew_${rv.now.id}`, `vnew_${rv.now.id}`, fresh1);
    const novel = fresh1.filter((p) => !rows.some((r) => similar(r.question, p.question) >= 0.8));
    addedN += novel.length;
    accepted.push(...dedupe([...rows, ...novel]));
  }
  for (const u of diff.added) {
    const rows: VerifiedPair[] = []; angles.forEach((_, k) => addNew(u, `gen_${u.id}_a${k}`, `ver_${u.id}_a${k}`, rows));
    const d = dedupe(rows); addedN += d.length; accepted.push(...d);
  }
  const freshUnits = new Set<string>([...diff.added.map((u) => u.id), ...diff.revised.map((r) => r.now.id)]);
  // held-out: questions that were held out before stay held out; a revised or new section gets held-out pairs only from questions that did not exist before
  const baseQ = new Set(baseRows.map((r) => r.question));
  const split = splitKeepingValid(accepted, keepValid, (r) => freshUnits.has(r.unit) && !baseQ.has(r.question));
  const w = writeDataset(out, newUnits, accepted, split, { guideName: o.guideName, docName: o.docName, noSystemRatio: o.noSystemRatio ?? 0.3, grounded: o.grounded, abstain: o.abstain, groundChars: o.groundChars, from: o.from });

  const carried = diff.same.reduce((s, x) => s + pairsOf(x.old.id).length, 0);
  const changedIds = [...freshUnits];
  const changedQuestions = accepted.filter((r) => freshUnits.has(r.unit)).map((r) => r.question);
  writeFileSync(join(out, "changed_units.json"), JSON.stringify({ units: changedIds, removed: diff.removed.map((u) => u.id), questions: changedQuestions, madeAt: new Date().toISOString() }, null, 1));
  const short = (s: string, n = 220) => (s.length > n ? s.slice(0, n) + "…" : s).replace(/\n/g, " ");
  // show the part that differs, not the unchanged start of the answer
  const around = (s: string, at: number) => { const from = Math.max(0, at - 40); return (from ? "…" : "") + s.slice(from, from + 200).replace(/\n/g, " ") + (from + 200 < s.length ? "…" : ""); };
  const firstDiff = (a: string, b: string) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; };
  const md = [
    `# Dataset update: ${o.guideName}`, ``,
    `Base: ${base}`, ``, `| sections | count |`, `|---|---|`,
    `| unchanged (pairs carried over) | ${diff.same.length} |`, `| revised (old pairs re-checked, new pairs added) | ${diff.revised.length} |`,
    `| new | ${diff.added.length} |`, `| removed (pairs dropped) | ${diff.removed.length} |`, ``,
    `| pairs | count |`, `|---|---|`,
    `| before | ${baseRows.length} |`, `| carried over unchanged | ${carried} |`,
    `| still true in revised sections | ${kept} |`, `| answer rewritten to match the new text | ${fixed} |`, `| dropped (no longer true or not answerable) | ${droppedN + diff.removed.reduce((s, x) => s + pairsOf(x.id).length, 0)} |`, `| added | ${addedN} |`,
    `| after | ${accepted.length} (${split.train.length} train, ${split.valid.length} held-out) |`, ``,
    `## Answers that changed`, ...(rewritten.length ? rewritten.slice(0, 80).flatMap((r) => [`- **${r.unit}** ${r.question}`, `  - before: ${around(r.before, firstDiff(r.before, r.after))}`, `  - now: ${around(r.after, firstDiff(r.before, r.after))}`]) : ["- none"]), ``,
    `## Pairs dropped from revised sections`, ...(dropped.length ? dropped.slice(0, 60).map((d) => `- ${d.unit}: ${d.question} (${d.why})`) : ["- none"]), ``,
    `## Next`, `Retrain on the whole updated dataset. Old facts cannot be deleted from an adapter, and training on the changes alone would leave the old answers in place.`,
    "```bash", `harness finetune run --data ${out} --doc "${o.newDoc}" --model <base.gguf> --from-lessons <previous run>/lessons.json`, "```",
  ].join("\n");
  writeFileSync(join(out, "changes.md"), md + "\n");
  log(`done: ${accepted.length} pairs (${kept} kept, ${fixed} rewritten, ${droppedN} dropped, ${addedN} added) → ${out}`);
  return { unchanged: diff.same.length, revised: diff.revised.length, added: diff.added.length, removed: diff.removed.length, before: baseRows.length, after: accepted.length, kept, rewritten: fixed, dropped: droppedN, newPairs: addedN, train: split.train.length, valid: split.valid.length, grounded: w.grounded, outDir: out };
}

function resolveSame(a: string, b: string): boolean { return resolve(a) === resolve(b); }

/** Records the sections and hashes of a manual next to a dataset that was made before updates existed. No model calls. */
export function snapshotDataset(doc: string, dir: string, guide: string, from?: number): { units: number } {
  const units = makeUnits(splitPages(readFileSync(doc, "utf8")), { from, prefix: "m" });
  const rows = readJsonl<VerifiedPair>(join(dir, "qa_verified.jsonl"));
  const ids = new Set(units.map((u) => u.id));
  const orphans = new Set(rows.map((r) => r.unit).filter((id) => !ids.has(id)));
  if (orphans.size) throw new Error(`${orphans.size} section id(s) in ${dir}/qa_verified.jsonl do not exist in this manual (e.g. ${[...orphans][0]}). This is not the manual the dataset was made from. Use --from=${from ?? 5} if the dataset skipped the first pages.`);
  writeDatasetMeta(dir, units, guide, from);
  return { units: units.length };
}
function writeDatasetMeta(dir: string, units: Unit[], guide: string, from?: number) {
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(buildManifest(units, guide, guide, from), null, 1));
  writeUnits(dir, units);
}

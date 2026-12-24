/**
 * Dataset builder: turn a product manual (markdown with `## Page N` headings) into closed-book SFT data.
 *
 *   1. split the manual into units of 1-3 pages (pure code, no model);
 *   2. several swarm agents write varied question/answer pairs for each unit, each from its own angle;
 *   3. a DIFFERENT agent fact-checks every pair against the page text (pass / fix / reject);
 *   4. code filters: duplicates, answers that point at "the page", too short / too long;
 *   5. writes chat-format JSONL (SourceMind SFT shape) plus a held-out paraphrase split and a report.
 *
 * Every model result is cached in <out>/cache, so a stopped run resumes where it stopped and nothing is paid for twice.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import type { ConfigStore } from "../config.js";
import { buildMainProvider } from "../providers/index.js";
import type { Provider } from "../providers/types.js";
import { lessonsPromptText } from "../finetune/analyze.js";
import { buildGrounded, GROUNDED_DEFAULTS, type GroundedOpts } from "./grounded.js";

// ───────────────────────── segmentation (pure) ─────────────────────────

export interface Page { n: number; text: string }
export interface Unit { id: string; pages: number[]; title: string; text: string }
export interface Pair { question: string; answer: string; type: string; topic: string }
export interface VerifiedPair extends Pair { unit: string; pages: number[]; by: string; checkedBy: string; verdict: "pass" | "fix"; score: number; skill: string }

const HEADER_RE = /^.{0,48}\b(?:User|Users|Developer|Developers|Administrator|Administrators|Modeler|Modelers|Analyst|Analysts)\s+Guide\s+v\s?[\d.]+\s+\d+\s*$/i;
const TOC_RE = /\.{5,}|(?:\s\.){5,}/;

export function splitPages(md: string): Page[] {
  const parts = md.split(/^## Page (\d+)\s*$/m);
  const pages: Page[] = [];
  for (let i = 1; i < parts.length; i += 2) pages.push({ n: Number(parts[i]), text: parts[i + 1] ?? "" });
  return pages;
}

export function cleanPage(text: string): string {
  return text.replace(/^---\s*$/gm, "").split("\n").map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l && !HEADER_RE.test(l) && !/^\d+$/.test(l)).join("\n");
}

/** Cover, licence, table-of-contents and near-empty pages teach nothing. */
export function isUseful(clean: string): boolean {
  if (clean.length < 300) return false;
  const lines = clean.split("\n");
  if (lines.filter((l) => TOC_RE.test(l)).length / lines.length > 0.25) return false;
  if (/Redistribution and use in source|PCRE LICEN|Permission is granted to anyone/i.test(clean)) return false;
  return true;
}

export function makeUnits(pages: Page[], opts: { min?: number; max?: number; from?: number; to?: number; prefix?: string } = {}): Unit[] {
  const min = opts.min ?? 1800, max = opts.max ?? 3800;
  const units: Unit[] = [];
  let cur: { pages: number[]; parts: string[]; len: number } | null = null;
  const flush = () => {
    if (!cur) return;
    const text = cur.parts.join("\n");
    const title = text.split("\n").find((l) => l.length > 2 && l.length < 80) ?? `Pages ${cur.pages[0]}`;
    units.push({ id: `${opts.prefix ?? "u"}_p${cur.pages[0]}${cur.pages.length > 1 ? "-" + cur.pages[cur.pages.length - 1] : ""}`, pages: cur.pages, title, text });
    cur = null;
  };
  for (const p of pages) {
    if (opts.from !== undefined && p.n < opts.from) continue;
    if (opts.to !== undefined && p.n > opts.to) continue;
    const clean = cleanPage(p.text);
    if (!isUseful(clean)) { flush(); continue; }
    if (cur && (cur.len >= min || cur.len + clean.length > max)) flush();
    if (!cur) cur = { pages: [], parts: [], len: 0 };
    cur.pages.push(p.n); cur.parts.push(clean); cur.len += clean.length;
  }
  flush();
  return units;
}

// ───────────────────────── prompts ─────────────────────────

export const QUESTION_TYPES = ["list", "explain", "howto", "fact", "compare", "troubleshoot", "yesno", "short"] as const;

export const ANGLES = [
  "ANGLE A (coverage): for every product, feature, screen, menu, parameter and procedure on the page write the plain questions a new user would ask: " +
  "\"Name all ...\", \"List the ...\", \"Explain about <thing>\", \"What is <thing>?\", \"How can I <task>?\", \"What are the steps to ...?\". Cover each topic on the page; skip nothing important.",
  "ANGLE B (depth and wording): write the harder and differently worded questions: exact values, defaults, limits, file and parameter names, menu paths, " +
  "why/when/difference questions, a short troubleshooting scenario (\"a user sees ..., what is wrong and how is it fixed?\"), yes/no questions that need an explained answer, " +
  "and very short colloquial questions (\"AS Load Balancer?\", \"start AS on windows cmd?\"). Re-ask the page's key facts in a different style from angle A.",
  "ANGLE C (how real users type): write questions the way people really ask in a chat, short and sometimes without full grammar, one per product, feature, screen, setting and task on the page. " +
  "Use forms like: \"Name all the AS Products?\", \"Explain about AS Load Balancer?\", \"Explain about AS Modeling Studio?\", \"How can I start this AS from command prompt on windows?\", " +
  "\"What does <button/option> do?\", \"Where do I set <setting>?\", \"Steps to <task>?\", \"<Feature> - what is it for?\". The answers must still be complete and exact.",
];

/** Extra pass: the product's own vocabulary. Teaches what every named thing is called and means, in the manual's exact words. */
export const VOCAB_ANGLE =
  "ANGLE D (domain vocabulary): for every product-specific term the excerpt defines or uses (menu, screen, dialog, button, check box, option, parameter, file, command, role, feature, data type, error name) " +
  "write a short question asking what it is, what it does or what it means, as a user would: \"What is the Preserve Joins check box?\", \"What does EnableCHOTF do?\", \"Release AnalyticServer - what is it?\". " +
  "The answer is one to three sentences, uses the manual's exact wording, and gives the term's purpose and any default or allowed values the excerpt states.";

export function genPrompt(unit: Unit, angle: string, count: number, docName: string, extra = ""): { system: string; user: string } {
  const system =
    `You write training data for a small assistant that must answer questions about a software manual FROM MEMORY, with no document at answer time. ` +
    `You are given one excerpt of "${docName}". Write ${count} question and answer pairs from it.\n\n` +
    `QUESTIONS\n- Real questions a user or engineer would type. Mix lengths: some terse ("Explain about AS Excel Add-in?"), some full sentences.\n` +
    `- Self-contained: name the product, screen or feature. Never write "this page", "the passage", "the guide", "the excerpt" or a page number.\n` +
    `- Vary the wording: do not start every question the same way, and ask important facts more than once in different styles.\n\n` +
    `ANSWERS (write the best possible answer)\n- Use ONLY facts in the excerpt. Never add facts from your own knowledge; never guess a value. If the excerpt does not say it, do not ask it.\n` +
    `- Complete: include every relevant name, value, default, limit, menu path, command, option, note and warning from the excerpt that bears on the question. A list question lists ALL items.\n` +
    `- Well organised: start with a direct answer, then numbered steps for procedures or bullets for lists, in plain text/markdown. Keep the manual's exact names (AS Modeling Studio, wlserver.exe, ModelandUNGReadOnly ...).\n` +
    `- Self-contained: never refer to "the excerpt", "above" or "the page"; no citations like [1].\n\n` +
    `${angle}\n${extra}\n` +
    `Each pair has "type" (one of ${QUESTION_TYPES.join(", ")}) and "topic" (2-6 words naming the fact it tests; use the SAME topic text for pairs that test the same fact).\n` +
    `Reply with ONLY a JSON array: [{"question":"...","answer":"...","type":"...","topic":"..."}, ...]. No commentary, no code fence.`;
  const user = `EXCERPT (pages ${unit.pages.join(", ")}; section "${unit.title}")\n\n${unit.text}`;
  return { system, user };
}


/** Extra, differently worded pairs for facts a trained model got wrong. Never copies the questions it must not see. */
export function augmentPrompt(unit: Unit, targets: { topic: string; question: string; answer: string }[], perTopic: number, avoid: string[], docName: string): { system: string; user: string } {
  const system =
    `You write extra training data for a small assistant that must answer questions about "${docName}" FROM MEMORY, with no document at answer time. ` +
    `A first round of training did not make the assistant learn the facts listed below. For EACH listed fact write ${perTopic} NEW question and answer pairs from the excerpt.\n\n` +
    `- Every new question must test the same fact but be worded very differently from the listed question and from each other: a terse chat style ("AS Load Balancer?"), a full sentence, a how-to, an explain-about, a yes/no with explanation, a scenario.\n` +
    `- Each answer is complete and states the key names, values, defaults, steps and paths of that fact exactly as the excerpt gives them, in the same clear order. Never add facts that are not in the excerpt.\n` +
    `- Keep an answer under about 900 characters: for a long procedure write several pairs, each covering one part (but each part must stand alone).\n` +
    `- Never write "the page", "the passage", "the guide", "the excerpt" or a page number. Do not reuse any question from the AVOID list.\n` +
    `Each pair has "type" (one of ${QUESTION_TYPES.join(", ")}) and "topic" (copy the listed topic exactly).\n` +
    `Reply with ONLY a JSON array: [{"question":"...","answer":"...","type":"...","topic":"..."}, ...]. No commentary, no code fence.`;
  const facts = targets.map((x, i) => `FACT ${i + 1} (topic: ${x.topic})\nListed question: ${x.question}\nReference answer: ${x.answer}`).join("\n\n");
  return { system, user: `EXCERPT (pages ${unit.pages.join(", ")}; section "${unit.title}")\n\n${unit.text}\n\n=== FACTS THE ASSISTANT FAILED ===\n\n${facts}\n\n=== AVOID THESE QUESTIONS ===\n${avoid.slice(0, 60).map((q) => "- " + q).join("\n")}` };
}

export function verifyPrompt(unit: Unit, pairs: Pair[]): { system: string; user: string } {
  const system =
    `You are a strict fact-checker for training data. You get a manual excerpt and numbered question/answer pairs written from it. ` +
    `Judge each answer ONLY against the excerpt.\n` +
    `- "pass": every claim in the answer is supported by the excerpt, and nothing important the question asks for is missing.\n` +
    `- "fix": the answer is mostly right but has a wrong or unsupported detail, or omits something the excerpt gives. Return the corrected, complete answer written ONLY from the excerpt.\n` +
    `- "reject": the question cannot be answered from the excerpt, is unclear without the page, or the answer is mostly wrong.\n` +
    `Also reject any pair whose question or answer refers to "the page", "the passage", "the guide" or "the excerpt".\n` +
    `Give "score" 1-5 (5 = faithful and complete as written). Reply with ONLY JSON: {"results":[{"i":0,"verdict":"pass|fix|reject","score":5,"answer":"(only for fix)","reason":"short"}, ...]} with one entry per pair.`;
  const list = pairs.map((p, i) => `#${i}\nQ: ${p.question}\nA: ${p.answer}`).join("\n\n");
  return { system, user: `EXCERPT (pages ${unit.pages.join(", ")})\n\n${unit.text}\n\n=== PAIRS TO CHECK ===\n\n${list}` };
}

// ───────────────────────── parsing and filters (pure) ─────────────────────────

export function stripThink(t: string): string { return t.replace(/<think>[\s\S]*?<\/think>/gi, "").trim(); }

export function parseJson(text: string): any {
  let t = stripThink(text).replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  const tries = [t];
  const a = t.indexOf("["), b = t.lastIndexOf("]"), c = t.indexOf("{"), d = t.lastIndexOf("}");
  if (a >= 0 && b > a) tries.push(t.slice(a, b + 1));
  if (c >= 0 && d > c) tries.push(t.slice(c, d + 1));
  for (const s of tries) { try { return JSON.parse(s); } catch { /* next */ } }
  // a reply cut off mid-array: keep the complete objects
  if (a >= 0) {
    const objs: any[] = [];
    const re = /\{[^{}]*"question"[\s\S]*?"topic"\s*:\s*"[^"]*"\s*\}/g;
    for (const m of t.slice(a).matchAll(re)) { try { objs.push(JSON.parse(m[0])); } catch { /* skip */ } }
    if (objs.length) return objs;
    // any other cut-off or partly broken list: keep every complete object, under the key the list had
    for (let i = a + 1, depth = 0, start = -1, str = false; i < t.length; i++) {
      const ch = t[i]!;
      if (str) { if (ch === "\\") i++; else if (ch === '"') str = false; continue; }
      if (ch === '"') str = true;
      else if (ch === "{") { if (depth++ === 0) start = i; }
      else if (ch === "}" && depth > 0 && --depth === 0) { try { objs.push(JSON.parse(t.slice(start, i + 1))); } catch { /* skip */ } }
    }
    if (objs.length) { const key = c >= 0 && c < a ? /"([A-Za-z_]\w*)"\s*:\s*$/.exec(t.slice(0, a))?.[1] : undefined; return key ? { [key]: objs } : objs; }
  }
  return null;
}

/** The reply was readable but not good enough; the task goes to the next agent and this one is not blamed for a failure. */
export class AskNext extends Error {}
const asked = new Map<string, number>();
/**
 * Read a {"results":[{"i":0,...}]} reply for n items. An incomplete reply, and a checker that turns down every single item,
 * are not taken at face value: the next agent is asked first. After two such tries the answer is accepted as it is.
 */
export function readResults(text: string, n: number, key: string, rejected?: (x: any) => boolean): any[] {
  const j = parseJson(text), all: any[] = Array.isArray(j?.results) ? j.results : Array.isArray(j) ? j : [];
  if (!all.length) throw new Error("no results parsed");
  const got = new Map<number, any>(); for (const x of all) { const i = Number(x?.i); if (Number.isInteger(i) && i >= 0 && i < n && !got.has(i)) got.set(i, x); }
  const res = [...got.values()], tries = asked.get(key) ?? 0;
  const why = got.size < Math.ceil(n * 0.9) ? `only ${got.size} of ${n} items answered` : rejected && n >= 4 && res.every(rejected) ? `every one of ${n} items turned down` : "";
  if (why && tries < 2) { asked.set(key, tries + 1); throw new AskNext(`${why}, asking another agent`); }
  asked.delete(key); if (!res.length) throw new Error("no results parsed"); return res;
}

export function parsePairs(text: string): Pair[] {
  const j = parseJson(text);
  const arr: any[] = Array.isArray(j) ? j : Array.isArray(j?.pairs) ? j.pairs : typeof j?.question === "string" ? [j] : [];
  return arr.map((x) => ({
    question: String(x?.question ?? "").trim(), answer: String(x?.answer ?? "").trim(),
    type: (QUESTION_TYPES as readonly string[]).includes(String(x?.type)) ? String(x.type) : "fact", topic: String(x?.topic ?? "").trim().toLowerCase(),
  })).filter((p) => p.question && p.answer);
}

const POINTS_AT_PAGE = /\b(?:the|this|above|following|given)\s+(?:passage|page|excerpt|text|guide|manual|document)\b|\bpages?\s+\d+\b|\bas (?:stated|described|mentioned) (?:above|earlier)\b|\[\d+\]/i;

export function badPair(p: Pair): string | null {
  if (p.question.length < 8 || p.question.length > 320) return "question length";
  if (p.answer.length < 25) return "answer too short";
  if (p.answer.length > 4000) return "answer too long";
  if (POINTS_AT_PAGE.test(p.question)) return "question points at the page";
  if (POINTS_AT_PAGE.test(p.answer)) return "answer points at the page";
  if (/do(?:es)? not (?:contain|mention|say|specify)|not (?:mentioned|specified) in/i.test(p.answer)) return "answer says the text is silent";
  return null;
}

const tokens = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9_\s.-]/g, " ").split(/\s+/).filter((w) => w.length > 2));
export function similar(a: string, b: string): number {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  let n = 0; for (const x of A) if (B.has(x)) n++;
  return n / (A.size + B.size - n);
}

/** Drop pairs whose question is a near-copy of one already kept (same unit), or whose answer is identical. */
export function dedupe<T extends { question: string; answer: string }>(pairs: T[], threshold = 0.85): T[] {
  const kept: T[] = [];
  const answers = new Set<string>();
  for (const p of pairs) {
    const a = p.answer.toLowerCase().replace(/\s+/g, " ");
    if (answers.has(a)) continue;
    if (kept.some((k) => similar(k.question, p.question) >= threshold)) continue;
    kept.push(p); answers.add(a);
  }
  return kept;
}

export function targetPairs(chars: number): number { return Math.max(6, Math.min(16, Math.round(chars / 230))); }

const SKILL_WORDS: Record<string, RegExp> = {
  modeler_measures_rules: /\b(datamap|data map|formula|formulae|function|measure data map|rule domain|custom formula|expression)\b/gi,
  admin_ops: /\b(server console|cache|ldap|authentication|users and groups|security|logging|backup|restore|ssl|tls|connection|license|shutdown|pause)\b/gi,
  admin_config: /\b(configuration|parameter|\.cfg|wlserver|timeout|threshold|restart)\b/gi,
  modeler_hierarchies: /\b(schema|dimension|hierarchy|member|join|table|alias|clone|attribute|level|database)\b/gi,
};
export function classifySkill(text: string): string {
  let best = "modeler_hierarchies", top = 0;
  for (const [k, re] of Object.entries(SKILL_WORDS)) { const n = (text.match(re) ?? []).length * (k === "modeler_hierarchies" ? 0.7 : 1); if (n > top) { top = n; best = k; } }
  return best;
}

export const SYSTEM_PROMPT = "You are a Circana AnalyticServer v18.1 documentation and engineering assistant. Answer accurately with complete steps, parameters, and syntax.";

const hashNum = (s: string) => parseInt(createHash("sha1").update(s).digest("hex").slice(0, 8), 16);

export interface SftRow { id: string; confirmed: true; skill: string; question_type: string; guide_name: string; page_ref: string; source: string; topic: string; messages: { role: string; content: string }[] }

export function toSft(v: VerifiedPair, guide: string, noSystemRatio: number): SftRow {
  const id = `ds_${createHash("sha1").update(v.unit + v.question).digest("hex").slice(0, 12)}`;
  const noSys = (hashNum(id) % 1000) / 1000 < noSystemRatio;
  return {
    id, confirmed: true, skill: v.skill, question_type: v.type, guide_name: guide, page_ref: v.pages.length > 1 ? `Page ${v.pages[0]}-${v.pages[v.pages.length - 1]}` : `Page ${v.pages[0]}`,
    source: "harness-dataset", topic: v.topic,
    messages: [...(noSys ? [] : [{ role: "system", content: SYSTEM_PROMPT }]), { role: "user", content: v.question }, { role: "assistant", content: v.answer }],
  };
}

/**
 * Held-out paraphrases: from every topic that has 3+ pairs in a unit, hold out one (by hash) so the model is tested on a
 * differently worded question about a fact it did train on. Closed-book recall under rephrasing is what we measure.
 */
export function splitTrainValid(rows: VerifiedPair[], holdoutEvery = 6): { train: VerifiedPair[]; valid: VerifiedPair[] } {
  const groups = new Map<string, VerifiedPair[]>();
  for (const r of rows) { const k = `${r.unit}|${r.topic}`; (groups.get(k) ?? groups.set(k, []).get(k)!).push(r); }
  const valid = new Set<VerifiedPair>();
  for (const g of groups.values()) if (g.length >= 3) { const pick = g[hashNum(g[0].unit + g[0].topic) % g.length]; if (hashNum(pick.question) % holdoutEvery !== 0 || g.length >= 4) valid.add(pick); }
  return { train: rows.filter((r) => !valid.has(r)), valid: rows.filter((r) => valid.has(r)) };
}

// ───────────────────────── manifest, content-keyed cache, shared assembly ─────────────────────────

export const unitHash = (u: Unit): string => createHash("sha1").update(u.text).digest("hex").slice(0, 16);

export interface Manifest { version: 1; guide: string; docName: string; createdAt: string; from?: number; prefix: string; units: Record<string, { hash: string; pages: number[]; chars: number }> }

export function buildManifest(units: Unit[], guide: string, docName: string, from?: number): Manifest {
  return { version: 1, guide, docName, createdAt: new Date().toISOString(), from, prefix: "m", units: Object.fromEntries(units.map((u) => [u.id, { hash: unitHash(u), pages: u.pages, chars: u.text.length }])) };
}

export const readManifest = (dir: string): Manifest | null => { try { return JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")); } catch { return null; } };
export function readUnits(dir: string): Unit[] | null {
  const p = join(dir, "units.jsonl");
  return existsSync(p) ? readFileSync(p, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l)) : null;
}
export const writeUnits = (dir: string, units: Unit[]) => writeFileSync(join(dir, "units.jsonl"), units.map((u) => JSON.stringify(u)).join("\n") + "\n");

/** Rows already held out stay held out; `eligible` rows (new questions in new or revised sections) get a fresh held-out split. */
export function splitKeepingValid(rows: VerifiedPair[], keepValid: Set<string>, eligible: (r: VerifiedPair) => boolean): { train: VerifiedPair[]; valid: VerifiedPair[] } {
  const valid: VerifiedPair[] = [], train: VerifiedPair[] = [], fresh: VerifiedPair[] = [];
  for (const r of rows) { if (keepValid.has(r.question)) valid.push(r); else if (eligible(r)) fresh.push(r); else train.push(r); }
  const s = splitTrainValid(fresh);
  return { train: [...train, ...s.train], valid: [...valid, ...s.valid] };
}

export interface WriteOpts { guideName: string; docName: string; noSystemRatio: number; grounded?: number; abstain?: number; groundChars?: number; from?: number }

/** Writes qa_verified.jsonl, sft_train/valid(.jsonl), sft_valid_grounded.jsonl, manifest.json and units.jsonl. */
export function writeDataset(out: string, units: Unit[], accepted: VerifiedPair[], split: { train: VerifiedPair[]; valid: VerifiedPair[] }, o: WriteOpts): { grounded: number; groundedValid: number } {
  const closed = (rows: VerifiedPair[]) => rows.map((r) => JSON.stringify(toSft(r, o.guideName, o.noSystemRatio)));
  const gOpts: Partial<GroundedOpts> = { chars: o.groundChars ?? GROUNDED_DEFAULTS.chars, abstainRatio: o.abstain ?? GROUNDED_DEFAULTS.abstainRatio };
  const gTrain = o.grounded ? buildGrounded(split.train, units, o.grounded, gOpts, o.guideName).map((r) => JSON.stringify(r)) : [];
  // every held-out question also gets a grounded copy (without abstaining) so open-book accuracy is measured on the same facts
  const gValid = o.grounded ? buildGrounded(split.valid, units, 1, { ...gOpts, abstainRatio: 0 }, o.guideName).map((r) => JSON.stringify(r)) : [];
  const nl = (a: string[]) => a.join("\n") + (a.length ? "\n" : "");
  writeFileSync(join(out, "qa_verified.jsonl"), nl(accepted.map((r) => JSON.stringify(r))));
  writeFileSync(join(out, "sft_train.jsonl"), nl([...closed(split.train), ...gTrain]));
  writeFileSync(join(out, "sft_valid.jsonl"), nl(closed(split.valid)));
  if (gValid.length) writeFileSync(join(out, "sft_valid_grounded.jsonl"), nl(gValid));
  writeFileSync(join(out, "manifest.json"), JSON.stringify(buildManifest(units, o.guideName, o.docName, o.from), null, 1));
  writeUnits(out, units);
  return { grounded: gTrain.length, groundedValid: gValid.length };
}

/** The verdict of a checker on one written pair → an accepted pair, or the reason it was dropped. */
export function acceptPair(p: Pair, r: any | undefined, minScore: number, fixMinScore = minScore): { pair?: Pair; verdict?: "pass" | "fix"; score?: number; why?: string } {
  if (!r) return { why: "not judged" };
  const verdict = String(r.verdict), score = Number(r.score) || 0;
  // the score rates the pair AS WRITTEN. A "fix" comes with a corrected answer written from the text, so it may be kept at a lower score.
  const floor = verdict === "fix" && r.answer ? fixMinScore : minScore;
  if (verdict === "reject" || score < floor) return { why: verdict === "reject" ? `rejected: ${String(r.reason ?? "").slice(0, 60)}` : `score ${score}` };
  const final: Pair = verdict === "fix" && r.answer ? { ...p, answer: String(r.answer).trim() } : p;
  const bad = badPair(final);
  if (bad) return { why: bad };
  return { pair: final, verdict: verdict === "fix" ? "fix" : "pass", score };
}

// ───────────────────────── the swarm run ─────────────────────────

export interface QaOpts {
  doc: string; outDir: string; guideName: string; docName: string;
  agents?: string[]; passes?: number; parallelPerAgent?: number; from?: number; to?: number; units?: number;
  noSystemRatio?: number; minScore?: number; lessons?: string; dryRun?: boolean; log?: (s: string) => void;
  /** add the "domain vocabulary" pass: what is each menu, option, parameter, file and feature called, and what does it mean */
  vocab?: boolean;
  /** share of pairs that also get a passage-grounded copy (0 = none); abstain = share of those that teach "not covered" */
  grounded?: number; abstain?: number; groundChars?: number;
}
export interface Agent { name: string; prov: Provider; maxOut: number; fails: number; benched: boolean; calls: number; ms: number }
export interface Task { key: string; kind: "gen" | "verify"; allowed: string[]; run: (a: Agent) => Promise<void> }


export function buildAgents(cfg: ConfigStore, wanted: string[] | undefined, log: (s: string) => void): Agent[] {
  const defs = cfg.data.agents ?? {};
  const names = wanted?.length ? wanted : Object.entries(defs).filter(([, d]: any) => d.swarm && d.swarm.enabled !== false).map(([n]) => n);
  const agents: Agent[] = [];
  for (const n of names) {
    const d: any = (defs as any)[n];
    if (!d?.model) { log(`  skip ${n}: no model in config`); continue; }
    const kenv = d.model.api_key_env;
    if (kenv && !cfg.secret(kenv)) { log(`  skip ${n}: key ${kenv} is not set`); continue; }
    agents.push({ name: n, prov: buildMainProvider(cfg, undefined, d.model), maxOut: Number(d.model.max_output_tokens) || 8192, fails: 0, benched: false, calls: 0, ms: 0 });
  }
  return agents;
}

const BENCH_AFTER = 4;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runQaDataset(cfg: ConfigStore, o: QaOpts): Promise<{ units: number; generated: number; verified: number; rejected: number; train: number; valid: number; grounded: number; outDir: string }> {
  const log = o.log ?? ((s: string) => console.log(s));
  const out = o.outDir;
  const cache = join(out, "cache");
  mkdirSync(cache, { recursive: true });
  const pages = splitPages(readFileSync(o.doc, "utf8"));
  let units = makeUnits(pages, { from: o.from, to: o.to, prefix: "m" });
  if (o.units) units = units.slice(0, o.units);
  log(`${pages.length} pages → ${units.length} units (${units.reduce((s, u) => s + u.text.length, 0).toLocaleString("en")} characters)`);

  const agents = buildAgents(cfg, o.agents, log);
  if (!agents.length) throw new Error("no usable agents (see --agents and the profile's agents: section)");
  log(`agents: ${agents.map((a) => `${a.name} (${a.prov.model})`).join(", ")}`);
  const passes = Math.max(1, Math.min(o.passes ?? 2, ANGLES.length));
  const angles = [...ANGLES.slice(0, passes), ...(o.vocab ? [VOCAB_ANGLE] : [])];
  const angleKey = (k: number) => (k < passes ? k : 9);          // the vocabulary pass keeps cache key a9 whatever --passes is
  let lessonsText = "";
  if (o.lessons && existsSync(o.lessons)) { try { lessonsText = lessonsPromptText(JSON.parse(readFileSync(o.lessons, "utf8"))); if (lessonsText) log("lessons from earlier training runs are added to the writing prompt"); } catch { /* ignore a bad file */ } }
  const per = Math.max(1, o.parallelPerAgent ?? 2);

  // Cache entries carry the hash of the text they were written from. An entry made from different text is a miss, so a changed
  // manual can never be answered from stale cache. Old entries without a hash are trusted only when the manifest or file
  // dates show the manual has not changed since they were written.
  const manifest = readManifest(out);
  let docMtime = 0; try { docMtime = statSync(o.doc).mtimeMs; } catch { /* ignore */ }
  const file = (k: string) => join(cache, k.replace(/[^\w.-]/g, "_") + ".json");
  const legacyOk = (u: Unit, f: string) => manifest ? manifest.units[u.id]?.hash === unitHash(u) : (existsSync(f) ? statSync(f).mtimeMs >= docMtime : false);
  const cached = (k: string, u: Unit) => {
    const f = file(k); if (!existsSync(f)) return null;
    const e = JSON.parse(readFileSync(f, "utf8"));
    return (e.h ? e.h === unitHash(u) : legacyOk(u, f)) ? e : null;
  };
  const save = (k: string, u: Unit, v: object) => writeFileSync(file(k), JSON.stringify({ ...v, h: unitHash(u) }));
  const names2 = agents.map((a) => a.name);
  if (manifest) { const changed = units.filter((u) => manifest.units[u.id] && manifest.units[u.id].hash !== unitHash(u)).length; if (changed) log(`${changed} unit(s) changed since the last run: their cached model output is ignored and regenerated`); }

  // ── phase 1: generation
  const genTasks: Task[] = [];
  units.forEach((u, ui) => {
    angles.forEach((angle, k) => {
      const key = `gen_${u.id}_a${angleKey(k)}`;
      if (cached(key, u)) return;
      const order = names2.map((_, j) => names2[(ui + k + j) % names2.length]);
      genTasks.push({ key, kind: "gen", allowed: order, run: async (a) => {
        const p = genPrompt(u, angle, targetPairs(u.text.length), o.docName, lessonsText);
        const r = await a.prov.chat({ messages: [{ role: "system", content: p.system }, { role: "user", content: p.user }], temperature: 0.6, maxTokens: a.maxOut });
        const pairs = parsePairs(r.content ?? "");
        if (!pairs.length) throw new Error(`no pairs parsed (finish=${r.finishReason}, ${String(r.content ?? "").length} chars)`);
        save(key, u, { unit: u.id, agent: a.name, angle: k, pairs });
      } });
    });
  });
  log(`generation: ${genTasks.length} calls to make (${units.length * angles.length - genTasks.length} cached)`);
  if (o.dryRun) { return { units: units.length, generated: 0, verified: 0, rejected: 0, train: 0, valid: 0, grounded: 0, outDir: out }; }
  await runTasks(agents, genTasks, per, log);

  // ── phase 2: verification by a different agent
  const verTasks: Task[] = [];
  units.forEach((u, ui) => {
    angles.forEach((_, k) => {
      const g = cached(`gen_${u.id}_a${angleKey(k)}`, u);
      if (!g) return;
      const key = `ver_${u.id}_a${angleKey(k)}`;
      if (cached(key, u)) return;
      const others = names2.filter((n) => n !== g.agent);
      const order = (others.length ? others : names2).map((_, j, arr) => arr[(ui + j) % arr.length]);
      const pairs: Pair[] = g.pairs;
      verTasks.push({ key, kind: "verify", allowed: order, run: async (a) => {
        const p = verifyPrompt(u, pairs);
        const r = await a.prov.chat({ messages: [{ role: "system", content: p.system }, { role: "user", content: p.user }], temperature: 0.1, maxTokens: a.maxOut });
        const results = readResults(r.content ?? "", pairs.length, key, (x) => x.verdict === "reject");
        save(key, u, { unit: u.id, genAgent: g.agent, checkedBy: a.name, results });
      } });
    });
  });
  log(`verification: ${verTasks.length} calls to make`);
  await runTasks(agents, verTasks, per, log);

  // ── phase 3: assemble
  const minScore = o.minScore ?? 4;
  const accepted: VerifiedPair[] = [];
  let generated = 0, rejected = 0;
  const reasons: Record<string, number> = {};
  const byAgent: Record<string, { gen: number; pass: number; fix: number; reject: number }> = {};
  const bump = (n: string, f: "gen" | "pass" | "fix" | "reject") => { (byAgent[n] ??= { gen: 0, pass: 0, fix: 0, reject: 0 })[f]++; };
  for (const u of units) {
    const unitRows: VerifiedPair[] = [];
    angles.forEach((_, k) => {
      const g = cached(`gen_${u.id}_a${angleKey(k)}`, u), v = cached(`ver_${u.id}_a${angleKey(k)}`, u);
      if (!g || !v) return;
      const byIdx = new Map<number, any>(v.results.map((r: any) => [Number(r.i), r]));
      g.pairs.forEach((p: Pair, i: number) => {
        generated++; bump(g.agent, "gen");
        const a = acceptPair(p, byIdx.get(i), minScore);
        if (!a.pair) { rejected++; reasons[a.why!] = (reasons[a.why!] ?? 0) + 1; bump(g.agent, "reject"); return; }
        bump(g.agent, a.verdict!);
        unitRows.push({ ...a.pair, unit: u.id, pages: u.pages, by: g.agent, checkedBy: v.checkedBy, verdict: a.verdict!, score: a.score!, skill: classifySkill(u.text) });
      });
    });
    const before = unitRows.length;
    const kept = dedupe(unitRows);
    if (before - kept.length) reasons["duplicate"] = (reasons["duplicate"] ?? 0) + before - kept.length;
    accepted.push(...kept);
  }
  const split = splitTrainValid(accepted);
  const w = writeDataset(out, units, accepted, split, { guideName: o.guideName, docName: o.docName, noSystemRatio: o.noSystemRatio ?? 0.3, grounded: o.grounded, abstain: o.abstain, groundChars: o.groundChars, from: o.from });
  const typeCount: Record<string, number> = {}; for (const a of accepted) typeCount[a.type] = (typeCount[a.type] ?? 0) + 1;
  const report = [
    `# Dataset report: ${o.guideName}`, ``,
    `- units: ${units.length}, generated pairs: ${generated}, accepted: ${accepted.length}, rejected: ${generated - accepted.length}`,
    `- train: ${split.train.length} closed-book + ${w.grounded} passage-grounded, held-out paraphrases (valid): ${split.valid.length}${w.groundedValid ? ` (+${w.groundedValid} grounded copies in sft_valid_grounded.jsonl)` : ""}`, ``,
    `## By question type`, ...Object.entries(typeCount).map(([k, n]) => `- ${k}: ${n}`), ``,
    `## By writing agent`, `| agent | written | pass | fixed | rejected |`, `|---|---|---|---|---|`,
    ...Object.entries(byAgent).map(([n, s]) => `| ${n} | ${s.gen} | ${s.pass} | ${s.fix} | ${s.reject} |`), ``,
    `## Why pairs were dropped`, ...Object.entries(reasons).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, n]) => `- ${n} × ${k}`), ``,
    `## Agent calls`, ...agents.map((a) => `- ${a.name}: ${a.calls} calls, ${Math.round(a.ms / 1000)} s${a.benched ? " (benched)" : ""}`),
  ].join("\n");
  writeFileSync(join(out, "report.md"), report + "\n");
  log(`accepted ${accepted.length}/${generated} pairs → ${split.train.length} train (+${w.grounded} grounded), ${split.valid.length} valid in ${out}`);
  return { units: units.length, generated, verified: accepted.length, rejected: generated - accepted.length, train: split.train.length, valid: split.valid.length, grounded: w.grounded, outDir: out };
}

/** Each agent runs `per` workers; a task goes to the first agent in its list that is not benched. A failing agent is benched and its tasks move on. */
export async function runTasks(agents: Agent[], tasks: Task[], per: number, log: (s: string) => void): Promise<void> {
  const byName = new Map(agents.map((a) => [a.name, a]));
  const pending = [...tasks];
  const attempts = new Map<string, number>();
  let done = 0, running = 0; const total = tasks.length; // a running task may still come back for another agent, so nobody leaves before it ends
  const owner = (t: Task) => t.allowed.find((n) => !byName.get(n)!.benched);
  const worker = async (a: Agent) => {
    for (;;) {
      if (a.benched) return;
      const i = pending.findIndex((t) => owner(t) === a.name);
      if (i < 0) { if (!running && pending.every((t) => !owner(t))) return; await sleep(50); continue; }
      const [t] = pending.splice(i, 1);
      const t0 = Date.now(); running++;
      try {
        await t.run(a); a.calls++; a.ms += Date.now() - t0; a.fails = 0; done++;
        if (done % 5 === 0 || done === total) log(`  ${t.kind} ${done}/${total}  (${a.name}, ${Math.round((Date.now() - t0) / 1000)} s)`);
      } catch (e: any) {
        if (!(e instanceof AskNext)) a.fails++; const n = (attempts.get(t.key) ?? 0) + 1; attempts.set(t.key, n);
        log(`  ✗ ${t.key} on ${a.name}: ${String(e?.message ?? e).split("\n")[0].slice(0, 140)}`);
        if (n < 3 * t.allowed.length) pending.push({ ...t, allowed: [...t.allowed.filter((x) => x !== a.name), a.name] }); // the next agent gets its turn first
        if (a.fails >= BENCH_AFTER) { a.benched = true; log(`  ${a.name} benched after ${a.fails} failures in a row; its tasks go to the others`); return; }
        if (!(e instanceof AskNext)) await sleep(2000);
      } finally { running--; }
    }
  };
  await Promise.all(agents.flatMap((a) => Array.from({ length: per }, () => worker(a))));
  if (pending.length) log(`  ${pending.length} ${tasks[0]?.kind ?? ""} task(s) could not be completed; rerun the command to retry them`);
}

export function appendLine(path: string, line: string) { appendFileSync(path, line + "\n"); }

/**
 * Passage-grounded ("open-book") training rows.
 *
 * Closed-book rows teach the model facts. Grounded rows teach it a different, more durable skill: read the excerpts that
 * are supplied in the prompt and answer from THEM, in the guide's own words, and say so when the excerpts do not cover the
 * question. With this skill a changed manual needs no retraining: the app passes the current text in the prompt.
 *
 * A grounded row is built from an already fact-checked pair, with no new model calls:
 *   - gold excerpt: the paragraphs of the pair's source text that best match the question and answer (kept short, so the
 *     whole row fits the trainer's context length),
 *   - hard distractors: a short paragraph from the one or two OTHER sections that look most like the question,
 *   - abstain rows: only distractors, answer = "the excerpts do not cover this" (teaches not to invent).
 * The excerpts are shuffled (deterministically) so the model cannot learn "the answer is in excerpt 1".
 */
import { createHash } from "node:crypto";
import type { Unit, VerifiedPair, SftRow } from "./qa.js";

export const GROUNDED_SYSTEM =
  "You are a documentation assistant for Circana AnalyticServer. Answer the question using ONLY the guide excerpts provided. " +
  "Use the guide's exact names, values, defaults and steps. If the excerpts do not contain the answer, say that they do not cover it instead of guessing.";

export const ABSTAIN_ANSWERS = [
  "The provided guide excerpts do not cover this, so I can't answer it from them.",
  "This is not covered in the excerpts provided. I would need the section of the guide that describes it.",
  "The excerpts provided don't say. I can't answer this reliably without the relevant part of the guide.",
  "I can't find this in the excerpts provided, so I won't guess.",
];

const hashNum = (s: string) => parseInt(createHash("sha1").update(s).digest("hex").slice(0, 8), 16);
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9_\s.-]/g, " ").split(/\s+/).filter((w) => w.length > 2);
const STOP = new Set(["the", "and", "for", "are", "you", "can", "how", "what", "does", "this", "that", "with", "from", "into", "when", "which", "your", "not", "have", "will", "all", "any", "use"]);
const keyWords = (s: string) => new Set(words(s).filter((w) => !STOP.has(w)));

/** Paragraph-like blocks of a unit: split on blank lines, then on single lines for the manual's step lists. */
export function blocks(text: string): string[] {
  const out: string[] = [];
  for (const para of text.split(/\n{2,}/)) {
    const lines = para.split("\n").map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    const joined = lines.join("\n");
    if (joined.length <= 600) out.push(joined);
    else { let cur = ""; for (const l of lines) { if (cur && cur.length + l.length > 400) { out.push(cur); cur = ""; } cur += (cur ? "\n" : "") + l; } if (cur) out.push(cur); }
  }
  return out;
}

/** The most relevant blocks of a unit for a question (and, for gold excerpts, its answer), in original order, within maxChars. */
export function pickExcerpt(unitText: string, query: string, maxChars: number): string {
  if (unitText.length <= maxChars) return unitText;
  const q = keyWords(query);
  const bl = blocks(unitText);
  const scored = bl.map((b, i) => { const w = keyWords(b); let hit = 0; for (const t of q) if (w.has(t)) hit++; return { i, b, s: hit / Math.sqrt(w.size + 4) }; });
  const take = new Set<number>(); let len = 0;
  for (const x of [...scored].sort((a, b) => b.s - a.s)) {
    if (x.s <= 0 && take.size) break;
    if (len + x.b.length > maxChars && take.size) continue;
    take.add(x.i); len += x.b.length + 1;
  }
  return scored.filter((x) => take.has(x.i)).map((x) => x.b).join("\n").slice(0, maxChars + 200);
}

/** Other units ranked by word overlap with the question: the confusable neighbours a real retriever would also return. */
export function distractorUnits(question: string, units: Unit[], excludeIds: Set<string>, k: number): Unit[] {
  const q = keyWords(question);
  return units.filter((u) => !excludeIds.has(u.id))
    .map((u) => { const w = keyWords(u.text.slice(0, 2500)); let hit = 0; for (const t of q) if (w.has(t)) hit++; return { u, s: hit / Math.sqrt(w.size + 8) + (hashNum(u.id + question) % 100) / 100000 }; })
    .sort((a, b) => b.s - a.s).slice(0, k).map((x) => x.u);
}

export interface GroundedOpts { chars: number; distractors: number; abstainRatio: number; maxRowChars: number }
export const GROUNDED_DEFAULTS: GroundedOpts = { chars: 900, distractors: 1, abstainRatio: 0.12, maxRowChars: 2400 };

export function formatExcerpts(items: { text: string; pages: number[]; title: string }[]): string {
  return "Guide excerpts:\n\n" + items.map((x, i) => `[${i + 1}] (${x.title}; page${x.pages.length > 1 ? "s" : ""} ${x.pages.length > 1 ? x.pages[0] + "-" + x.pages[x.pages.length - 1] : x.pages[0]})\n${x.text}`).join("\n\n");
}

export interface GroundedRow extends SftRow { mode: "grounded"; unit: string; question: string; abstain: boolean }

/** In how many sections does each word occur: a word found in a few sections is a specific term, one found everywhere says nothing. */
export function documentFrequency(all: Unit[]): Map<string, number> {
  const df = new Map<string, number>();
  for (const u of all) for (const w of keyWords(u.text)) df.set(w, (df.get(w) ?? 0) + 1);
  return df;
}

export function toGrounded(v: VerifiedPair, units: Map<string, Unit>, all: Unit[], o: GroundedOpts, guide: string, dfIn?: Map<string, number>): GroundedRow | null {
  const gold = units.get(v.unit);
  if (!gold) return null;
  const id = `gr_${createHash("sha1").update(v.unit + v.question).digest("hex").slice(0, 12)}`;
  const h = hashNum(id);
  let abstain = (h % 1000) / 1000 < o.abstainRatio;
  let dist = distractorUnits(v.question, all, new Set([v.unit]), Math.max(abstain ? 8 : o.distractors, 0));
  if (abstain) {
    // an abstain row must be TRUE: none of its excerpts may contain the answer, or the model would learn to refuse answerable questions
    const df = dfIn ?? documentFrequency(all), rareMax = Math.max(1, Math.floor(0.15 * all.length));
    const all_ = keyWords(v.answer), rare = new Set([...all_].filter((w) => (df.get(w) ?? 0) <= rareMax));
    const need = rare.size >= 2 ? rare : all_;
    const covers = (u: Unit) => { const w = keyWords(u.text); let hit = 0; for (const t of need) if (w.has(t)) hit++; return need.size > 0 && hit / need.size >= 0.5; };
    dist = dist.filter((u) => !covers(u)).slice(0, 2);
    if (!dist.length) { abstain = false; dist = distractorUnits(v.question, all, new Set([v.unit]), o.distractors); }
  }
  const parts: { text: string; pages: number[]; title: string; gold: boolean }[] = [];
  if (!abstain) parts.push({ text: pickExcerpt(gold.text, v.question + " " + v.answer, o.chars), pages: gold.pages, title: gold.title, gold: true });
  for (const d of dist) parts.push({ text: pickExcerpt(d.text, v.question, Math.round(o.chars * 0.5)), pages: d.pages, title: d.title, gold: false });
  if (!parts.length) return null;
  parts.sort((a, b) => hashNum(id + a.title + a.gold) - hashNum(id + b.title + b.gold));
  const answer = abstain ? ABSTAIN_ANSWERS[h % ABSTAIN_ANSWERS.length] : v.answer;
  const row: GroundedRow = {
    id, confirmed: true, skill: v.skill, question_type: v.type, guide_name: guide, page_ref: `Page ${gold.pages[0]}`, source: "harness-dataset-grounded", topic: v.topic,
    mode: "grounded", unit: v.unit, question: v.question, abstain,
    messages: [
      { role: "system", content: GROUNDED_SYSTEM },
      { role: "user", content: `${formatExcerpts(parts)}\n\nQuestion: ${v.question}` },
      { role: "assistant", content: answer },
    ],
  };
  // a row longer than the trainer's context would be cut off in the answer, which teaches the wrong thing: skip it
  return row.messages.reduce((s, m) => s + m.content.length, 0) > o.maxRowChars ? null : row;
}

/** Grounded rows for a set of verified pairs. `ratio` is the share of pairs that also get a grounded copy. */
export function buildGrounded(rows: VerifiedPair[], units: Unit[], ratio: number, o: Partial<GroundedOpts>, guide: string): GroundedRow[] {
  const opts = { ...GROUNDED_DEFAULTS, ...o };
  const map = new Map(units.map((u) => [u.id, u]));
  const out: GroundedRow[] = [];
  const df = documentFrequency(units);
  for (const v of rows) {
    if ((hashNum("g" + v.unit + v.question) % 1000) / 1000 >= ratio) continue;
    const r = toGrounded(v, map, units, opts, guide, df);
    if (r) out.push(r);
  }
  return out;
}

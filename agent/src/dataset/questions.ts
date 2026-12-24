/**
 * Question writing by swarm agents, for any guide and any model.
 * The caller describes what each question must ask; an agent words it; plain code keeps the good wordings and asks again
 * ONLY for what is missing, telling the agent why the others were dropped. Rules here never name a product or a dataset.
 *
 * Misses these rules cover:
 *  - a short, cut-off or malformed reply used to throw the whole batch away  -> keep what is usable, re-ask the rest
 *  - a timeout or an empty reply on a big batch                             -> split the batch and go on
 *  - a changed or missing number or name                                    -> every required term is checked
 *  - one stock sentence or opening pasted into most questions               -> repeats are capped per batch
 *  - stiff wording copied from the description                              -> long copied runs are dropped
 *  - a wording whose meaning drifted                                        -> a second agent labels it without seeing the intended label
 *  - a question that leaves out a detail its answer needs, or gives it away  -> a second agent rebuilds the answer from the question alone
 *  - instructions or list marks that leak into the question                  -> those questions are dropped, and the lists use marks no user types
 *  - a checker that answers "unclear" to nearly everything                  -> its answer does not count, the next checker is asked
 */
import { parseJson, similar } from "./qa.js";

export type AskFn = (system: string, user: string) => Promise<string>;
export interface AskSpec { id: string; text: string; must?: string[]; mustNot?: string[]; label?: string }   // mustNot: the answer, which the question may not give away
export interface Wording { id: string; question: string; label?: string }
export interface WriteOpts {
  per: number;                 // wordings wanted per spec
  note?: string;               // something every question must also say
  noteTest?: RegExp;           // how to recognise it
  min?: number;                // usable wordings per spec that count as enough (default: half of per)
  rounds?: number;             // follow-up requests for missing ones (default 2)
  banned?: RegExp;             // text that must not appear
  maxChars?: number;
  maxCopied?: number;           // longest run of words that may come from the description (default 5)
  rules?: string;               // extra lines for the writer
  log?: (s: string) => void;
}

const NUMBER_WORDS = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(" ");
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Typographic quotes, dashes and spaces to plain ones, so checks and training text agree. */
export function plainText(s: string): string {
  return s.replace(/[\u2010-\u2015]/g, "-").replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, "'").replace(/[\u00a0\u202f\u2009]/g, " ").replace(/\s+/g, " ").trim();
}

/** Is a required term there? Numbers may be written 27,000 or "three"; plain words may be singular or plural. */
export function hasTerm(question: string, term: string): boolean {
  const q = plainText(question).toLowerCase().replace(/(\d),(?=\d{3}\b)/g, "$1"), t = plainText(term).toLowerCase();
  if (/^\d+(\.\d+)?$/.test(t)) {
    const forms = [t, ...(/\.0+$/.test(t) ? [t.replace(/\.0+$/, "")] : [])];
    if (forms.some((f) => new RegExp(`(?<![\\d.])${esc(f)}(?!\\d|\\.\\d)`).test(q))) return true;
    const n = Number(t); return Number.isInteger(n) && n <= 20 && new RegExp(`\\b${NUMBER_WORDS[n]}\\b`).test(q);
  }
  if (q.includes(t)) return true;
  if (!/^[a-z]{4,}$/.test(t)) return false;
  const stem = t.endsWith("ies") ? t.slice(0, -3) + "(?:y|ies)" : t.endsWith("s") ? esc(t.slice(0, -1)) + "s?" : esc(t) + "(?:s|es)?";
  return new RegExp(`\\b${stem}\\b`).test(q);
}

/** Read {"id": ["...", ...]} replies, also when they are cut off, have stray quotes, or group the lists one level deeper. */
export function keyedLists(text: string, ids: string[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const flat = (v: any): string[] => typeof v === "string" ? [v] : Array.isArray(v) ? v.flatMap(flat) : v && typeof v === "object" ? (typeof v.question === "string" ? [v.question] : Object.values(v).flatMap(flat)) : [];
  let j: any = null; try { j = parseJson(text); } catch { /* fall through */ }
  if (Array.isArray(j)) j = Object.assign({}, ...j.filter((x) => x && typeof x === "object").map((x: any) => (x.id && !x[x.id] ? { [x.id]: x.questions ?? x.messages ?? x } : x)));
  if (j && typeof j === "object") for (const id of ids) if (j[id] !== undefined) out[id] = flat(j[id]);
  if (ids.some((id) => !out[id]?.length)) {
    const at = ids.map((id) => ({ id, i: text.search(new RegExp(`"?\\b${esc(id)}\\b"?\\s*:`)) })).filter((x) => x.i >= 0).sort((a, b) => a.i - b.i);
    at.forEach(({ id, i }, k) => {
      if (out[id]?.length) return;
      const part = text.slice(i, at[k + 1]?.i ?? text.length).replace(/^[^:]*:/, "");
      const lines = part.split("\n").map((l) => l.trim()).filter((l) => /^["\-*\d]/.test(l)).map((l) => l.replace(/^(?:[-*]|\d+[.)])\s*/, "").replace(/^"/, "").replace(/"?\s*[\],}]*$/, "").replace(/\\"/g, "'")).filter((l) => l.length > 8 && !/^\w+"\s*:/.test(l));
      const found = lines.length > 1 ? lines : [...part.matchAll(/"((?:[^"\\]|\\.){9,})"(?!\s*:)/g)].map((m) => m[1]!.replace(/\\"/g, "'"));
      if (found.length) out[id] = found;
    });
  }
  return out;
}

const words = (s: string) => plainText(s).toLowerCase().match(/[a-z0-9_.%-]+/g) ?? [];
/** Longest run of words taken over from the description, not counting required terms (those must be copied). */
export function copiedRun(question: string, description: string, must: string[] = []): number {
  const strip = (s: string) => { let t = plainText(s).toLowerCase(); for (const m of [...must].sort((a, b) => b.length - a.length)) t = t.split(m.toLowerCase()).join(" \u0001 "); return t.match(/\u0001|[a-z0-9_%-]+/g) ?? []; };
  const a = strip(question), b = strip(description); let best = 0;
  for (let i = 0; i < a.length; i++) for (let k = 0; k < b.length; k++) { let n = 0, real = 0; while (a[i + n] !== undefined && a[i + n] === b[k + n]) { if (a[i + n] !== "\u0001") real++; n++; } if (real > best) best = real; }
  return best;
}

/** Sentences and openings that come back in many questions of one batch: keep only the first few of each. */
export function capRepeats(list: Wording[], maxSame = Math.max(2, Math.ceil(list.length * 0.08))): { keep: Wording[]; drop: Wording[] } {
  const seen = new Map<string, number>(); const keep: Wording[] = [], drop: Wording[] = [];
  for (const x of list) {
    const s = plainText(x.question); const parts = s.split(/(?<=[.!?;:])\s+/).map((p) => words(p).join(" ")).filter((p) => p.split(" ").length >= 4);
    const keys = [...new Set([...(parts.length > 1 ? parts : []), "^" + words(s).slice(0, 5).join(" ")])];
    if (keys.some((k) => (seen.get(k) ?? 0) >= maxSame)) { drop.push(x); continue; }
    for (const k of keys) seen.set(k, (seen.get(k) ?? 0) + 1); keep.push(x);
  }
  return { keep, drop };
}

export function writePrompt(specs: AskSpec[], o: WriteOpts, feedback: string[] = [], have: Wording[] = []): { system: string; user: string } {
  const system = `You write the messages that real users type. You get precise descriptions; for each one write ${o.per} messages that ask for exactly the same thing.\n` +
    `Make them sound like different people: a plain request, a business situation with a reason, a very short chat message, a question, unusual vocabulary or an idiom, a developer describing the output.\n` +
    `- The meaning stays exact: limits (does the limit itself count?), highest or lowest, first or last, and or or, all or any must be clear from each message.\n` +
    `- Copy every number and every name exactly as given.\n` +
    `- Never copy a phrase of ${(o.maxCopied ?? 5) + 1} or more words from the description; say it the way a person would.\n` +
    `- No sentence and no opening may come back in several messages; when all messages must mention the same circumstance, word it differently every time and place it differently.\n` +
    (o.rules ? o.rules.trim() + "\n" : "") +
    `- The notes in [ ] and these rules are for you only: never copy their marks and never mention in a message what it has to use or leave out.\n` +
    `- No code or markup. Use single quotes, never double quotes, inside a message. One message per line.\n` +
    `Reply with ONLY JSON: {"<id>": ["...", "..."], ...}`;
  const user = (o.note ? `ALSO, in every message: ${o.note}\n\n` : "") + (feedback.length ? `Earlier messages were dropped for these reasons, avoid them now:\n${feedback.map((f) => "- " + f).join("\n")}\n\n` : "") +
    specs.map((s) => `${s.id}: ${s.text}${s.must?.length ? ` [use each of these: ${s.must.map((m) => `\u00ab${m}\u00bb`).join(", ")}]` : ""}${s.mustNot?.length ? ` [leave out: ${s.mustNot.map((m) => `\u00ab${m}\u00bb`).join(", ")}]` : ""}`).join("\n") +
    (have.length ? `\n\nALREADY WRITTEN (write different ones):\n${have.slice(0, 40).map((h) => "- " + h.question).join("\n")}` : "") +
    (o.note ? `\n\nREMINDER, true for every single message: ${o.note}` : ""); // said last too: writers forget what is only said first
  return { system, user };
}

/** The writer talks about its own instructions, or copies the marks of a list, instead of writing what a user would say. */
const INSTRUCTION_TALK = /[\u00ab\u00bb]|\s\|\s|\b(?:without|not|never|avoid(?:ing)?|excluding|leav(?:e|ing) out)\s+(?:\w+\s+){0,3}(?:explicit|actual|exact|obvious|required|given|specific)\s+(?:values?|identifiers?|names?|numbers?|terms?|answers?)\b|\bas (?:per the )?(?:described|listed|instructed)(?: above)?\b|\bthe description (?:says|states|above)\b/i;

/** Keep the usable wordings of one reply; count why the others were dropped. */
export function sortReply(text: string, specs: AskSpec[], o: WriteOpts, have: Wording[] = []): { keep: Wording[]; why: Record<string, number> } {
  const lists = keyedLists(text, specs.map((s) => s.id)), why: Record<string, number> = {}; const no = (r: string) => { why[r] = (why[r] ?? 0) + 1; };
  const good: Wording[] = [];
  for (const s of specs) for (const raw of lists[s.id] ?? []) {
    const q = plainText(raw);
    if (q.length < 10 || q.length > (o.maxChars ?? 450)) { no("too short or too long"); continue; }
    if ((s.must ?? []).some((m) => !hasTerm(q, m))) { no("a required number or name was missing or changed"); continue; }
    if ((s.mustNot ?? []).some((m) => hasTerm(q, m))) { no("it gave the answer away"); continue; }
    if (INSTRUCTION_TALK.test(q)) { no("it repeated the instructions or their list marks"); continue; }
    if (o.banned?.test(q)) { no("it contained code, markup or a forbidden word"); continue; }
    if (o.noteTest && !o.noteTest.test(q)) { no("it left out what every message must also say"); continue; }
    if (copiedRun(q, s.text, s.must) > (o.maxCopied ?? 5)) { no("it copied a long phrase from the description"); continue; }
    if ([...have, ...good].some((h) => h.id === s.id && similar(h.question, q) >= 0.85)) { no("it nearly repeated another message"); continue; }
    good.push({ id: s.id, question: q, label: s.label });
  }
  const both = [...have, ...good], r = capRepeats(both, Math.max(2, Math.ceil(specs.length * o.per * 0.08)));
  if (r.drop.length) why["the same sentence or opening came back in many messages"] = r.drop.length;
  const old = new Set(have); return { keep: r.keep.filter((x) => !old.has(x)), why };
}

/** Write wordings for all specs. Never throws a usable wording away; re-asks only for specs that are short; splits after a failure. */
export async function writeQuestions(ask: AskFn, specs: AskSpec[], o: WriteOpts): Promise<{ keep: Wording[]; short: string[]; why: Record<string, number>; calls: number }> {
  const min = o.min ?? Math.ceil(o.per / 2), have: Wording[] = [], why: Record<string, number> = {}; let calls = 0;
  const lacking = (l: AskSpec[]) => l.filter((s) => have.filter((h) => h.id === s.id).length < min);
  const once = async (part: AskSpec[], depth: number): Promise<void> => {
    const reasons = Object.entries(why).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k), mine = have.filter((h) => part.some((s) => s.id === h.id));
    const p = writePrompt(part, o, reasons, mine); let got = 0; calls++;
    try { const r = sortReply(await ask(p.system, p.user), part, o, mine); got = r.keep.length; have.push(...r.keep); for (const [k, v] of Object.entries(r.why)) why[k] = (why[k] ?? 0) + v; }
    catch (e) { o.log?.(`call failed: ${String((e as Error).message).slice(0, 100)}`); }
    if (!got && part.length > 1 && depth < 2) { const h = Math.ceil(part.length / 2); o.log?.(`nothing usable for ${part.length} specs, splitting`); await once(part.slice(0, h), depth + 1); await once(part.slice(h), depth + 1); }
  };
  await once(specs, 0);
  for (let r = 0; r < (o.rounds ?? 2); r++) { const l = lacking(specs); if (!l.length) break; await once(l, 1); }
  const left = lacking(specs).map((s) => s.id);
  if (left.length) o.log?.(`${left.length} of ${specs.length} items still have fewer than ${min} usable questions: ${left.slice(0, 20).join(", ")}`); // a gap is never silent
  return { keep: have, short: left, why, calls };
}

/** A second agent names the meaning of each wording without seeing the intended label; only agreeing ones are kept. */
export async function blindCheck(checkers: AskFn[], labels: Record<string, string>, items: Wording[], tries = 2, log?: (s: string) => void): Promise<{ keep: Wording[]; drop: (Wording & { said?: string })[]; checker: number }> {
  const order = items.map((x) => x).sort(() => Math.random() - 0.5);
  const system = `You classify requests. For each numbered request choose the one label that matches its meaning exactly, or "unclear" if the request does not settle it. The example after each label shows the meaning; names and numbers will differ.\nLABELS:\n` +
    Object.entries(labels).map(([k, v]) => `- ${k}: e.g. ${v}`).join("\n") + `\nReply with ONLY JSON: {"1": "label", "2": "label", ...}`;
  for (let c = 0; c < checkers.length; c++) for (let t = 0; t < tries; t++) {
    try {
      const j = parseJson(await checkers[c]!(system, order.map((x, i) => `${i + 1}. ${x.question}`).join("\n")));
      if (!j || typeof j !== "object" || order.filter((_, i) => typeof j[i + 1] === "string").length < order.length * 0.9) { log?.(`checker ${c} gave an incomplete answer`); continue; }
      // a checker that cannot decide on most of a batch has not judged it: ask again or ask the next one
      if (order.length >= 8 && order.filter((_, i) => /^unclear$/i.test(j[i + 1])).length > order.length * 0.6) { log?.(`checker ${c} called most of the batch unclear`); continue; }
      const keep: Wording[] = [], drop: (Wording & { said?: string })[] = [];
      order.forEach((x, i) => { if (j[i + 1] === x.label) keep.push(x); else drop.push({ ...x, said: j[i + 1] }); });
      return { keep, drop, checker: c };
    } catch (e) { log?.(`checker ${c}: ${String((e as Error).message).slice(0, 80)}`); }
  }
  throw new Error("no checker gave a usable answer");
}

/**
 * Share one agent between many callers without drowning it: a timeout or an overload error halves the number of calls
 * in flight, a run of good calls raises it by one again. Works for any provider; no model-specific limits.
 */
export function paced(ask: AskFn, max = 8, log?: (s: string) => void): AskFn & { limit(): number } {
  let limit = max, busy = 0, good = 0, lastCut = 0; const waiting: (() => void)[] = [];
  const pump = () => { while (busy < limit && waiting.length) { busy++; waiting.shift()!(); } };
  const f = async (system: string, user: string) => {
    await new Promise<void>((res) => { waiting.push(res); pump(); }); const started = Date.now();
    try { const r = await ask(system, user); if (++good >= limit * 2 && limit < max) { limit++; good = 0; } return r; }
    catch (e) {
      good = 0;
      // calls that were already in flight when the limit was cut say nothing about the new limit
      if (/tim(?:ed|e)[ -]?out|429|503|overload|rate.?limit|too many/i.test(String((e as Error).message)) && started >= lastCut && limit > 1) { limit = Math.max(1, Math.floor(limit / 2)); lastCut = Date.now(); log?.(`slowing down to ${limit} calls at a time`); }
      throw e;
    } finally { busy--; pump(); }
  };
  return Object.assign(f, { limit: () => limit });
}

/** What a reworded question must keep: numbers, quoted text, switches, file names, and names written like code or in capitals. */
export function requiredTerms(question: string): string[] {
  const q = plainText(question), out = new Set<string>();
  for (const m of q.matchAll(/(?<![\w.])\d+(?:\.\d+)?(?![\w.]*[A-Za-z_])/g)) out.add(m[0]);
  for (const m of q.matchAll(/(?<!\S)--?[A-Za-z][\w-]*|[A-Za-z_][\w]*(?:[.:_][A-Za-z0-9_]+)+|\b[a-z]+[A-Z]\w*|\b[A-Z][a-z0-9]+[A-Z]\w*|\b[A-Z]{2,}[a-z]\w*|\b[A-Z][A-Z0-9]{1,}\b/g)) out.add(m[0].replace(/[.:]+$/, ""));
  return [...out];
}
/** Reword existing questions with all the rules above; ids are positions in the list. */
export async function reword(ask: AskFn, questions: string[], per: number, log?: (s: string) => void): Promise<{ i: number; variants: string[] }[]> {
  const r = await writeQuestions(ask, questions.map((q, i) => ({ id: `q${i}`, text: q, must: requiredTerms(q) })), { per, log, maxCopied: 7, rules: "- The description is itself a question; ask for the same thing in other words. Do not answer it, do not add hints or information, and keep product, menu and field names exactly as written." });
  return questions.map((_, i) => ({ i, variants: r.keep.filter((k) => k.id === `q${i}`).map((k) => k.question) })).filter((g) => g.variants.length);
}

export interface RebuildItem { id: string; question: string; data?: string; expect: Record<string, string | string[]>; hints?: Record<string, string> }
const sameValue = (got: unknown, want: string): boolean => { const n = (x: unknown) => plainText(String(x ?? "")).toLowerCase().replace(/^['"#]+|['"]+$/g, "").replace(/(\d),(?=\d{3}\b)/g, "$1"); return n(got) === n(want); };
/**
 * The strongest check: a second agent works out every detail of the answer from the question alone (plus the data shown with it).
 * A question that leaves a detail out, or says another one, cannot be rebuilt and is dropped. An expected list means: a free answer that must contain all of them.
 */
export async function rebuildCheck(checkers: AskFn[], items: RebuildItem[], tries = 2, log?: (s: string) => void): Promise<{ keep: RebuildItem[]; drop: (RebuildItem & { wrong: string[] })[]; checker: number }> {
  const system = `For each numbered message work out the listed fields from the message alone (and the data printed with it, if any). Never guess: if a field cannot be told from the message, write "unclear". ` +
    `Where allowed values are given, choose one of them. For the field "answer" write a short, complete answer to the message.\nReply with ONLY JSON: {"1": {"<field>": "<value>", ...}, "2": {...}, ...}`;
  const user = items.map((x, i) => `${i + 1}. MESSAGE: ${x.question}${x.data ? `\n   DATA: ${x.data}` : ""}\n   FIELDS: ${Object.keys(x.expect).map((k) => k + (x.hints?.[k] ? ` (${x.hints[k]})` : "")).join("; ")}`).join("\n");
  for (let c = 0; c < checkers.length; c++) for (let t = 0; t < tries; t++) {
    try {
      const j = parseJson(await checkers[c]!(system, user));
      const have = items.filter((_, i) => j?.[i + 1] && typeof j[i + 1] === "object").length;
      if (have < items.length * 0.9) { log?.(`checker ${c} rebuilt only ${have} of ${items.length}`); continue; }
      const keep: RebuildItem[] = [], drop: (RebuildItem & { wrong: string[] })[] = [];
      items.forEach((x, i) => {
        const g = j[i + 1] ?? {}, wrong = Object.entries(x.expect).filter(([k, v]) => Array.isArray(v) ? !v.every((w) => hasTerm(String(g[k] ?? ""), w)) : !sameValue(g[k], v)).map(([k, v]) => `${k}: wanted ${v}, got ${String(g[k] ?? "nothing").slice(0, 80)}`);
        if (wrong.length) drop.push({ ...x, wrong }); else keep.push(x);
      });
      if (items.length >= 8 && !keep.length) { log?.(`checker ${c} rebuilt nothing correctly`); continue; } // the checker failed, not every question
      return { keep, drop, checker: c };
    } catch (e) { log?.(`checker ${c}: ${String((e as Error).message).slice(0, 80)}`); }
  }
  throw new Error("no checker gave a usable answer");
}

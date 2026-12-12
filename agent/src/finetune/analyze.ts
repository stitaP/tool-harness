/**
 * Fine-tuning analysis (pure code, no model, no I/O): what the evaluation says about WHY a round worked or failed,
 * what to change next, and the lessons to carry into the next dataset.
 */

export interface Hyper { rank: number; alpha: number; lr: number; epochs: number; batch: number; layers: number; maxLen: number }

export interface EvalItem {
  id: string; kind: "valid" | "probe" | "open"; question: string; reference: string; answer: string;
  score: number;                       // 0-100: judge score (or key-fact recall when no judge answered)
  judged: boolean; recall: number | null; loop: boolean; truncated: boolean;
  type: string; page: number; topic: string; unit: string;
  refChars: number; keyFacts: number; paraphrases: number;   // how many training pairs share this item's topic
  reason?: string; changed?: boolean;
}

export interface Bucket { name: string; n: number; pass: number; passRate: number; meanScore: number }
export interface Factor { factor: string; buckets: Bucket[]; spread: number; finding?: string }

export interface RoundStats {
  n: number; pass: number; passRate: number; meanScore: number; loops: number; truncated: number;
  valid: { n: number; passRate: number; meanScore: number };
  probe: { n: number; passRate: number; meanScore: number };
  /** the same held-out facts asked WITH the guide excerpts in the prompt (reading skill); absent when the dataset has no grounded rows */
  open?: { n: number; passRate: number; meanScore: number };
  /** held-out questions from sections that changed in the latest manual update; absent when nothing changed */
  changed?: { n: number; passRate: number };
}

export interface Lessons {
  updated: string;
  history: { round: number; hyper: Hyper; trainPairs: number; validPass: number; probePass: number; loss?: number; note?: string }[];
  factors: Factor[];
  findings: string[];
  recommendations: { paraphrasesPerFact?: number; maxAnswerChars?: number; weakTypes?: string[]; hyper?: Partial<Hyper>; notes: string[] };
}

export const PASS_SCORE = 70;

/** Facts a good answer must contain: numbers, identifiers (wlserver.exe, AS_CERT_SUBJECT), Title Case names, join symbols, file names. */
export function keyFacts(ref: string): string[] {
  const ks = new Set<string>();
  for (const m of ref.match(/\b\d[\d,.]*\b/g) ?? []) { const t = m.replace(/[.,]+$/, ""); if (t.length >= 2) ks.add(t); }
  for (const m of ref.match(/\b[A-Za-z]*[A-Z_][A-Za-z_0-9]*[A-Z_0-9][A-Za-z_0-9]*\b/g) ?? []) if (m.length > 2 && !/^[A-Z][a-z]+$/.test(m)) ks.add(m.toLowerCase());
  for (const m of ref.match(/[<>01]-[<>01]/g) ?? []) ks.add(m);
  for (const m of ref.match(/\b[A-Z][a-z]+(?: [A-Z][a-z]+)+\b/g) ?? []) ks.add(m.toLowerCase());
  for (const m of ref.match(/\b[\w-]+\.(?:exe|cfg|xml|pol|jsonl?|log|dll)\b/gi) ?? []) ks.add(m.toLowerCase());
  return [...ks].filter((k) => !["null", "number", "true", "false"].includes(k));
}

export function recallOf(answer: string, ref: string): number | null {
  const ks = keyFacts(ref);
  if (!ks.length) return null;
  const a = answer.toLowerCase();
  return Math.round(100 * ks.filter((k) => a.includes(k.toLowerCase())).length / ks.length);
}

export function looping(a: string): boolean { return /(.{12,}?)\1{3,}/s.test(a); }

export function summarize(all: EvalItem[], passScore = PASS_SCORE): RoundStats {
  const items = all.filter((i) => i.kind !== "open");
  const part = (k: "valid" | "probe" | "open", xs = all.filter((i) => i.kind === k)) => ({ n: xs.length, passRate: xs.length ? xs.filter((i) => i.score >= passScore).length / xs.length : 0, meanScore: xs.length ? xs.reduce((s, i) => s + i.score, 0) / xs.length : 0 });
  const pass = items.filter((i) => i.score >= passScore).length;
  const ch = items.filter((i) => i.changed);
  return {
    n: items.length, pass, passRate: items.length ? pass / items.length : 0,
    meanScore: items.length ? Math.round(items.reduce((s, i) => s + i.score, 0) / items.length * 10) / 10 : 0,
    loops: items.filter((i) => i.loop).length, truncated: items.filter((i) => i.truncated).length,
    valid: part("valid"), probe: part("probe"),
    ...(all.some((i) => i.kind === "open") ? { open: part("open") } : {}),
    ...(ch.length ? { changed: { n: ch.length, passRate: ch.filter((i) => i.score >= passScore).length / ch.length } } : {}),
  };
}

function bucket(name: string, xs: EvalItem[], passScore: number): Bucket {
  const pass = xs.filter((i) => i.score >= passScore).length;
  return { name, n: xs.length, pass, passRate: xs.length ? pass / xs.length : 0, meanScore: xs.length ? Math.round(xs.reduce((s, i) => s + i.score, 0) / xs.length) : 0 };
}

const FACTORS: { name: string; of: (i: EvalItem) => string; order?: string[] }[] = [
  { name: "reference answer length", of: (i) => i.refChars < 250 ? "short (<250 chars)" : i.refChars < 600 ? "medium (250-600)" : i.refChars < 1200 ? "long (600-1200)" : "very long (>1200)", order: ["short (<250 chars)", "medium (250-600)", "long (600-1200)", "very long (>1200)"] },
  { name: "paraphrases of the fact in training", of: (i) => i.paraphrases <= 1 ? "1 or 0" : i.paraphrases === 2 ? "2" : i.paraphrases === 3 ? "3" : "4+", order: ["1 or 0", "2", "3", "4+"] },
  { name: "key facts per answer", of: (i) => i.keyFacts <= 2 ? "0-2 facts" : i.keyFacts <= 5 ? "3-5 facts" : i.keyFacts <= 9 ? "6-9 facts" : "10+ facts", order: ["0-2 facts", "3-5 facts", "6-9 facts", "10+ facts"] },
  { name: "question type", of: (i) => i.type },
  { name: "position in the manual", of: (i) => i.page < 45 ? "pages <45 (schema)" : i.page < 90 ? "pages 45-89 (console, models, dimensions)" : "pages 90+ (hierarchy, rules, tools)" },
];

export function factorTable(items: EvalItem[], passScore = PASS_SCORE): Factor[] {
  return FACTORS.map((f) => {
    const groups = new Map<string, EvalItem[]>();
    for (const i of items) { const k = f.of(i); (groups.get(k) ?? groups.set(k, []).get(k)!).push(i); }
    const names = f.order ? f.order.filter((n) => groups.has(n)) : [...groups.keys()].sort();
    const buckets = names.map((n) => bucket(n, groups.get(n)!, passScore));
    const big = buckets.filter((b) => b.n >= 4);
    const spread = big.length >= 2 ? Math.max(...big.map((b) => b.passRate)) - Math.min(...big.map((b) => b.passRate)) : 0;
    const out: Factor = { factor: f.name, buckets, spread: Math.round(spread * 100) / 100 };
    if (spread >= 0.15) {
      const hi = big.reduce((a, b) => (b.passRate > a.passRate ? b : a)), lo = big.reduce((a, b) => (b.passRate < a.passRate ? b : a));
      out.finding = `${f.name}: "${hi.name}" passes ${Math.round(hi.passRate * 100)}% (n=${hi.n}) but "${lo.name}" only ${Math.round(lo.passRate * 100)}% (n=${lo.n})`;
    }
    return out;
  });
}

/** What the evidence says to do the next time a dataset is made. */
export function recommend(factors: Factor[], stats: RoundStats): Lessons["recommendations"] {
  const rec: Lessons["recommendations"] = { notes: [] };
  const get = (n: string) => factors.find((f) => f.factor === n);
  const para = get("paraphrases of the fact in training");
  if (para && para.buckets.length >= 2) {
    const big = para.buckets.filter((b) => b.n >= 4);
    const lowB = big.find((b) => b.name === "1 or 0"), hiB = big.filter((b) => b.name !== "1 or 0").sort((a, b) => b.passRate - a.passRate)[0];
    if (lowB && hiB && hiB.passRate - lowB.passRate >= 0.15) { rec.paraphrasesPerFact = hiB.name === "4+" ? 5 : Number(hiB.name) + 1; rec.notes.push(`Facts asked in several wordings are recalled better (${Math.round(hiB.passRate * 100)}% vs ${Math.round(lowB.passRate * 100)}%): write at least ${rec.paraphrasesPerFact} differently worded questions for every core fact.`); }
  }
  const len = get("reference answer length");
  if (len) {
    const big = len.buckets.filter((b) => b.n >= 4);
    const short = big.find((b) => b.name.startsWith("short") || b.name.startsWith("medium")), vlong = big.find((b) => b.name.startsWith("very long") || b.name.startsWith("long"));
    if (short && vlong && short.passRate - vlong.passRate >= 0.15) { rec.maxAnswerChars = 900; rec.notes.push(`Long answers are the weak spot (${Math.round(vlong.passRate * 100)}% vs ${Math.round(short.passRate * 100)}% for short ones): keep an answer under about 900 characters and split a big procedure into several focused questions (one per step group).`); }
  }
  const types = get("question type");
  if (types) {
    const weak = types.buckets.filter((b) => b.n >= 4 && b.passRate + 0.15 <= stats.passRate).map((b) => b.name);
    if (weak.length) { rec.weakTypes = weak; rec.notes.push(`Weak question types: ${weak.join(", ")}. Write more of these and check them harder.`); }
  }
  const facts = get("key facts per answer");
  if (facts?.finding) rec.notes.push(`Fact-dense answers are harder (${facts.finding}). Spread dense facts over several questions.`);
  if (stats.loops > 0) rec.notes.push(`${stats.loops} answers fell into repetition loops: lower the learning rate or add more short and mid-length answers ending cleanly.`);
  if (stats.truncated > 0) rec.notes.push(`${stats.truncated} answers hit the token limit: raise the evaluation token limit or shorten the reference answers.`);
  return rec;
}

export function decideNext(h: Hyper, stats: RoundStats, history: Lessons["history"]): { hyper: Hyper; actions: string[]; augment: boolean } {
  const next = { ...h }; const actions: string[] = []; let augment = true;
  const probe = stats.probe.n ? stats.probe.passRate : stats.valid.passRate, valid = stats.valid.passRate;
  const prev = history.length >= 2 ? history[history.length - 2] : null;
  if (probe < 0.75) {
    // the model has not even learned what it was shown: train harder before adding data
    if (next.epochs < 6) { next.epochs = Math.min(6, h.epochs + (probe < 0.4 ? 2 : 1)); actions.push(`undertrained (training questions pass only ${Math.round(probe * 100)}%): epochs ${h.epochs} → ${next.epochs}`); }
    else if (next.rank < 32) { next.rank *= 2; next.alpha = next.rank * 2; actions.push(`still undertrained after ${h.epochs} epochs: rank ${h.rank} → ${next.rank}`); }
    else { next.lr = Math.min(h.lr * 1.5, 6e-4); actions.push(`still undertrained: learning rate ${h.lr} → ${next.lr}`); }
    if (probe < 0.4) augment = false;
  } else if (probe - valid > 0.15) {
    actions.push(`memorised but not generalised (train ${Math.round(probe * 100)}% vs held-out ${Math.round(valid * 100)}%): add differently worded questions for the failed facts`);
  } else {
    actions.push(`train and held-out are close (${Math.round(probe * 100)}% / ${Math.round(valid * 100)}%): add data for the failed facts and train one more epoch`);
    if (next.epochs < 6) next.epochs += 1;
  }
  if (stats.loops > 0 && next.lr > 1e-4) { next.lr = Math.round(next.lr * 0.7 * 1e6) / 1e6; actions.push(`repetition loops seen: lr lowered to ${next.lr}`); }
  if (prev && stats.passRate <= prev.validPass - 0.02 && history.length >= 3) actions.push("held-out score did not improve over the previous round; the data, not the settings, is the lever now");
  return { hyper: next, actions, augment };
}

export function buildLessons(prev: Lessons | null, round: { round: number; hyper: Hyper; trainPairs: number; stats: RoundStats; loss?: number; note?: string }, items: EvalItem[]): Lessons {
  const factors = factorTable(items.filter((i) => i.kind !== "open"));
  const history = [...(prev?.history ?? []).filter((h) => h.round !== round.round), { round: round.round, hyper: round.hyper, trainPairs: round.trainPairs, validPass: round.stats.valid.passRate, probePass: round.stats.probe.passRate, loss: round.loss, note: round.note }];
  const rec = recommend(factors, round.stats);
  // the best round so far tells which settings to keep
  const best = history.reduce((a, b) => (b.validPass > a.validPass ? b : a));
  rec.hyper = best.hyper;
  const findings = factors.map((f) => f.finding).filter(Boolean) as string[];
  if (history.length >= 2) {
    const a = history[history.length - 2], b = history[history.length - 1];
    const d = Math.round((b.validPass - a.validPass) * 100);
    findings.push(`round ${a.round} → ${b.round}: held-out pass ${Math.round(a.validPass * 100)}% → ${Math.round(b.validPass * 100)}% (${d >= 0 ? "+" : ""}${d} pts) with ${b.trainPairs - a.trainPairs >= 0 ? "+" : ""}${b.trainPairs - a.trainPairs} training pairs, epochs ${a.hyper.epochs}→${b.hyper.epochs}, rank ${a.hyper.rank}→${b.hyper.rank}`);
  }
  return { updated: new Date().toISOString(), history, factors, findings, recommendations: rec };
}

export function lessonsMarkdown(l: Lessons, title: string): string {
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  return [
    `# Fine-tuning lessons: ${title}`, ``, `Updated ${l.updated}`, ``,
    `## Rounds`, `| round | training pairs | epochs | rank | lr | held-out pass | training-question pass |`, `|---|---|---|---|---|---|---|`,
    ...l.history.map((h) => `| ${h.round} | ${h.trainPairs} | ${h.hyper.epochs} | ${h.hyper.rank} | ${h.hyper.lr} | ${pct(h.validPass)} | ${pct(h.probePass)} |`), ``,
    `## What separated passes from failures`, ...(l.findings.length ? l.findings.map((f) => `- ${f}`) : ["- no factor separated them by 15 points or more yet"]), ``,
    `## Factor tables`, ...l.factors.flatMap((f) => [`### ${f.factor}`, `| bucket | questions | pass rate | mean score |`, `|---|---|---|---|`, ...f.buckets.map((b) => `| ${b.name} | ${b.n} | ${pct(b.passRate)} | ${b.meanScore} |`), ``]),
    `## Do this the next time a dataset is made`, ...(l.recommendations.notes.length ? l.recommendations.notes.map((n) => `- ${n}`) : ["- (not enough evidence yet)"]),
    `- Settings of the best round so far: ${JSON.stringify(l.recommendations.hyper)}`, ``,
  ].join("\n");
}

/** Text added to the dataset writer's prompt when lessons exist. */
export function lessonsPromptText(l: Lessons | null | undefined): string {
  const r = l?.recommendations; if (!r) return "";
  const lines: string[] = [];
  if (r.paraphrasesPerFact) lines.push(`- Ask every core fact in at least ${r.paraphrasesPerFact} differently worded questions (training showed facts asked once are forgotten).`);
  if (r.maxAnswerChars) lines.push(`- Keep each answer under about ${r.maxAnswerChars} characters; split a long procedure or a list of many items into several focused questions (training showed long answers are the weak spot).`);
  if (r.weakTypes?.length) lines.push(`- Write extra questions of these types, which the model found hardest: ${r.weakTypes.join(", ")}.`);
  return lines.length ? `\nLESSONS FROM EARLIER TRAINING RUNS (follow them):\n${lines.join("\n")}\n` : "";
}

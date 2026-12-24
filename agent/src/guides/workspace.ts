/**
 * Guide workspaces: the pre-training side of fine-tuning (see the model-training-harness method).
 * A workspace is a folder holding `guide-workspace.json`: one source guide, the rules for splitting it into sections,
 * scope rules per section, values treated as variables, sizing targets and where to train.
 *   chapters()   find the guide's chapters (markdown headings, else the table of contents) and label each with a kind of task
 *   propose()    group chapters into sections: one section per kind of task, leave-out rules, merge small, split large
 *   reorganize() write sections/<slug>/source.md with one home per paragraph: text outside a section's scope moves to the
 *                section whose scope it fits, or is left out, and every move is reported
 *   coverage()   per section: facts, training rows per fact, facts with enough rows, tests and test points no training answer teaches
 *   rounds()     scores of every dataset round of a section (score_kf eval_scores.json, scores.json, rescore.json)
 *   createDatasets() runs the existing `harness dataset build-related | qa` commands on each section's source.md
 * Nothing here is tied to one guide: every rule comes from the workspace settings.
 */
import { spawn } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync, openSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

export const SETTINGS_FILE = "guide-workspace.json";

export interface KindRule { kind: string; label: string; keywords: string[] }
export interface SectionDef {
  name: string; kind: string; chapters: string[];
  scope: { include: string[]; exclude: string[] };   // regexes: paragraphs matching exclude (and no include) leave this section
  registry?: string; train: string[]; tests: string[]; rounds: { name: string; scores: string }[]; datasetDir?: string;
}
export interface Settings {
  name: string; source: string; registry?: string;
  split: { byTask: boolean; oneHome: boolean; minFacts: number; maxFacts: number; leaveOut: string[] };
  kinds: KindRule[];
  variables: { name: string; pattern: string }[];
  targetRowsPerFact: number; testSize: number;
  model: { name: string; where: "mac" | "kaggle" | "colab"; maxLen: number; epochs: number };
  generator: { command: "build-related" | "qa"; agents: string };
  sections: SectionDef[];
}

export const DEFAULT_KINDS: KindRule[] = [
  { kind: "config", label: "Configuration settings", keywords: ["default value", "need restart", "configuration parameter", "wlserver\\.cfg", "\\.cfg\\b", "when true"] },
  { kind: "api", label: "API requests and responses", keywords: ["<\\w+:\\w+", "request", "response", "attribute", "soap", "envelope", "fault"] },
  { kind: "query", label: "Query language", keywords: ["\\bxql\\b", "\\bmdx\\b", "\\bsql\\b", "syntax", "tuplelist", "function", "expression"] },
  { kind: "tool", label: "Tools and utilities", keywords: ["utility", "command line", "\\.exe\\b", "\\.sh\\b", "run the", "option -"] },
  { kind: "procedure", label: "Install and procedures", keywords: ["^\\s*\\d+\\.\\s", "click", "navigate to", "install", "select "] },
  { kind: "concept", label: "Concepts and features", keywords: [] },
];

export function defaults(source = "", name = ""): Settings {
  return {
    name: name || (source ? basename(source).replace(/\.\w+$/, "") : "New guide"), source,
    split: { byTask: true, oneHome: true, minFacts: 40, maxFacts: 1500, leaveOut: ["^copyright", "trademark", "table of contents", "^contents$", "revision history", "change log", "^index$", "^glossary$", "notices?$"] },
    kinds: DEFAULT_KINDS,
    variables: [
      { name: "version numbers", pattern: "\\b\\d+\\.\\d+(\\.\\d+)*\\b" },
      { name: "namespace hosts", pattern: "https?://[\\w.-]+(/[\\w.-]+)*" },
      { name: "dates", pattern: "\\b\\d{4}-\\d{2}-\\d{2}\\b" },
      { name: "host names", pattern: "\\b(localhost|[\\w-]+\\.(com|net|org|local))\\b" },
    ],
    targetRowsPerFact: 26, testSize: 200,
    model: { name: "SmolLM2-360M", where: "mac", maxLen: 512, epochs: 2 },
    generator: { command: "build-related", agents: "" },
    sections: [],
  };
}

// ── workspaces ──
const listFile = (home: string) => join(home, "guide-workspaces.json");
export function listWorkspaces(home: string): { dir: string; name: string; source: string; sections: number }[] {
  const dirs: string[] = existsSync(listFile(home)) ? JSON.parse(readFileSync(listFile(home), "utf8")) : [];
  return dirs.filter((d) => existsSync(join(d, SETTINGS_FILE))).map((d) => { const s = load(d); return { dir: d, name: s.name, source: s.source, sections: s.sections.length }; });
}
export function addWorkspace(home: string, dir: string, source?: string, name?: string): Settings {
  dir = resolve(dir); mkdirSync(dir, { recursive: true });
  const f = join(dir, SETTINGS_FILE);
  if (!existsSync(f)) { if (!source || !existsSync(source)) throw new Error("give the source guide (a .md or .txt file that exists)"); writeFileSync(f, JSON.stringify(defaults(resolve(source), name), null, 1)); }
  const dirs: string[] = existsSync(listFile(home)) ? JSON.parse(readFileSync(listFile(home), "utf8")) : [];
  if (!dirs.includes(dir)) { dirs.push(dir); mkdirSync(home, { recursive: true }); writeFileSync(listFile(home), JSON.stringify(dirs, null, 1)); }
  return load(dir);
}
export function load(dir: string): Settings {
  const s = JSON.parse(readFileSync(join(dir, SETTINGS_FILE), "utf8"));
  const d = defaults(s.source, s.name);
  return { ...d, ...s, split: { ...d.split, ...s.split }, model: { ...d.model, ...s.model }, generator: { ...d.generator, ...s.generator }, sections: (s.sections ?? []).map(fixSection) };
}
function fixSection(x: any): SectionDef {
  return { name: String(x.name ?? "section"), kind: String(x.kind ?? "concept"), chapters: x.chapters ?? [], scope: { include: x.scope?.include ?? [], exclude: x.scope?.exclude ?? [] }, registry: x.registry || undefined, train: x.train ?? [], tests: x.tests ?? [], rounds: x.rounds ?? [], datasetDir: x.datasetDir || undefined };
}
export function save(dir: string, s: Settings): Settings {
  const cur = existsSync(join(dir, SETTINGS_FILE)) ? load(dir) : defaults();
  const next = { ...cur, ...s, sections: (s.sections ?? cur.sections).map(fixSection) };
  for (const r of [...next.split.leaveOut, ...next.variables.map((v) => v.pattern), ...next.kinds.flatMap((k) => k.keywords), ...next.sections.flatMap((x) => [...x.scope.include, ...x.scope.exclude])]) {
    try { new RegExp(r, "i"); } catch { throw new Error(`not a valid pattern: ${r}`); }
  }
  writeFileSync(join(dir, SETTINGS_FILE), JSON.stringify(next, null, 1));
  return next;
}

// ── chapters ──
export interface Chapter { title: string; from: number; to: number; words: number; kind: string; scores: Record<string, number>; facts: number; estFacts: number; factSource: "registry" | "estimate"; registryGap: boolean; leftOut?: string }
const re = (p: string) => new RegExp(p, "im");
const words = (s: string) => (s.match(/[A-Za-z0-9_]+/g) ?? []).length;

export function readLines(file: string): string[] { return readFileSync(file, "utf8").split(/\r?\n/); }

/** Markdown headings if the guide has them, else the table of contents found again in the body. A title that repeats gets
 *  " (2)", " (3)" so every chapter has its own name in section lists. */
export function findChapters(lines: string[]): { title: string; from: number }[] {
  const seen = new Map<string, number>();
  return findChaptersRaw(lines).map((c) => { const n = (seen.get(c.title) ?? 0) + 1; seen.set(c.title, n); return n > 1 ? { ...c, title: `${c.title} (${n})` } : c; });
}
function findChaptersRaw(lines: string[]): { title: string; from: number }[] {
  const heads = lines.map((l, i) => ({ m: l.match(/^(#{1,3})\s+(.+?)\s*#*$/), i })).filter((x) => x.m);
  if (heads.length >= 5) return heads.map((x) => ({ title: x.m![2].trim(), from: x.i }));
  const toc: { title: string; at: number }[] = [];
  lines.forEach((l, i) => { const m = l.match(/^\s*(.{3,120}?)\s*(\.\s?){5,}[\s.]*\d+\s*$/); if (m) toc.push({ title: m[1].replace(/\s+/g, " ").trim(), at: i }); });
  if (toc.length < 3) return [{ title: "Whole guide", from: 0 }];
  const start = Math.max(...toc.map((t) => t.at)) + 1;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const out: { title: string; from: number }[] = []; let pos = start;
  for (const t of toc) {
    const k = norm(t.title); if (k.length < 3) continue;
    for (let i = pos; i < lines.length; i++) {
      const n = norm(lines[i]);
      if (n === k || ((n.startsWith(k) || n.endsWith(k)) && n.length <= k.length + 3)) { out.push({ title: t.title, from: i }); pos = i + 1; break; }
    }
  }
  return out.length >= 3 ? [{ title: "Front matter", from: 0 }, ...out] : [{ title: "Whole guide", from: 0 }];
}

export function classify(text: string, kinds: KindRule[]): { kind: string; scores: Record<string, number> } {
  const n = Math.max(1, words(text)) / 1000, scores: Record<string, number> = {};
  for (const k of kinds) {
    if (!k.keywords.length) continue;
    let hits = 0; for (const kw of k.keywords) hits += (text.match(new RegExp(kw, "gim")) ?? []).length;
    scores[k.kind] = Math.round((hits / n) * 10) / 10;
  }
  const best = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
  const fallback = kinds.find((k) => !k.keywords.length)?.kind ?? "concept";
  return { kind: best && best[1] >= 12 ? best[0] : fallback, scores };
}

interface RegFact { id: string; text: string; line?: number; section?: string; quote?: string }
export function readRegistry(file?: string): RegFact[] {
  if (!file || !existsSync(file)) return [];
  const raw = JSON.parse(readFileSync(file, "utf8")); const arr: any[] = Array.isArray(raw) ? raw : raw.facts ?? raw.params ?? raw.parameters ?? Object.values(raw);
  return arr.filter((f) => f && typeof f === "object").map((f, i) => ({
    id: String(f.id ?? f.name ?? `f${i}`), text: String(f.fact ?? f.text ?? f.description ?? f.name ?? ""),
    line: Array.isArray(f.source_lines) ? Number(f.source_lines[0]) : typeof f.line === "number" ? f.line : undefined, section: f.section ?? f.unit,
    quote: String(f.quote ?? f.source_quote ?? (Array.isArray(f.snippets) ? f.snippets[0] ?? "" : "")),
  }));
}

/** Line (0-based) of each registry fact in this guide: found by its quote, else its line number, else -1. Registries often number
 *  lines per page or per chunk, so a quote found in the text wins over a stored line number. */
export function placeFacts(reg: RegFact[], lines: string[]): Map<string, number> {
  const sq: string[] = [], at: number[] = [];
  lines.forEach((l, i) => { for (const c of l.toLowerCase()) if (/[a-z0-9]/.test(c)) { sq.push(c); at.push(i); } });
  const doc = sq.join(""), out = new Map<string, number>();
  for (const f of reg) {
    const q = (f.quote ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const k = q.length >= 24 ? doc.indexOf(q.slice(0, 60)) : -1;
    out.set(f.id, k >= 0 ? at[k] : f.line != null && !reg.some((g) => (g.quote ?? "").length >= 24) ? f.line - 1 : -1);
  }
  return out;
}
const placed = new Map<string, { key: string; v: Map<string, number> }>();
export function factLines(s: Settings, reg: RegFact[], lines: string[]): Map<string, number> {
  const key = `${s.source}|${s.registry}|${reg.length}|${existsSync(s.source) ? statSync(s.source).mtimeMs : 0}`;
  const hit = placed.get(key); if (hit) return hit.v;
  const v = placeFacts(reg, lines); placed.clear(); placed.set(key, { key, v }); return v;
}

export function chapters(s: Settings): Chapter[] {
  const lines = readLines(s.source); const found = findChapters(lines); const reg = readRegistry(s.registry); const where = factLines(s, reg, lines);
  const leave = s.split.leaveOut.map(re);
  return found.map((c, i) => {
    const to = i + 1 < found.length ? found[i + 1].from : lines.length; const text = lines.slice(c.from, to).join("\n");
    const { kind, scores } = classify(text, s.kinds);
    const inReg = reg.filter((f) => { const l = where.get(f.id) ?? -1; return l >= c.from && l < to; }).length;
    const est = text.split(/(?<=[.!?])\s+|\n\s*[•\-–]\s+|\n\s*\d+\.\s+/).filter((x) => words(x) >= 6).length;
    const lo = leave.find((r) => r.test(c.title.trim()));
    return { title: c.title, from: c.from + 1, to, words: words(text), kind, scores, facts: reg.length ? inReg : est, estFacts: est, factSource: reg.length ? "registry" : "estimate", registryGap: reg.length > 0 && est >= 20 && inReg < est / 3, leftOut: lo ? `title matches leave-out rule ${lo.source}` : words(text) < 15 ? "almost no text" : undefined } as Chapter;
  });
}

/** Line ranges of the chapters named, in guide order; a title listed twice takes its first two occurrences. */
export function chapterSpans(found: { title: string; from: number }[], total: number, titles: string[]): number[][] {
  const want = new Map<string, number>(); for (const t of titles) want.set(t, (want.get(t) ?? 0) + 1);
  const out: number[][] = [];
  found.forEach((c, i) => { const n = want.get(c.title) ?? 0; if (n > 0) { out.push([c.from, i + 1 < found.length ? found[i + 1].from : total]); want.set(c.title, n - 1); } });
  return out;
}

// ── proposal ──
export interface Proposal { sections: (SectionDef & { facts: number; estFacts: number; words: number; why: string; registryGaps: string[] })[]; leftOut: { title: string; why: string; words: number }[]; chapters: Chapter[] }
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "section";

export function propose(s: Settings): Proposal {
  const ch = chapters(s); const leftOut = ch.filter((c) => c.leftOut).map((c) => ({ title: c.title, why: c.leftOut!, words: c.words }));
  const keep = ch.filter((c) => !c.leftOut);
  const groups = new Map<string, Chapter[]>();
  if (s.split.byTask) for (const c of keep) { if (!groups.has(c.kind)) groups.set(c.kind, []); groups.get(c.kind)!.push(c); }
  else groups.set("guide", keep);
  const label = (k: string) => s.kinds.find((x) => x.kind === k)?.label ?? k;
  let secs: Proposal["sections"] = [];
  const size = (c: Chapter) => Math.max(c.facts, c.registryGap ? c.estFacts : 0);   // a registry that misses a chapter must not make it look small
  for (const [kind, cs] of groups) {
    const total = cs.reduce((a, c) => a + size(c), 0);
    const parts: Chapter[][] = [];
    if (total > s.split.maxFacts) { let cur: Chapter[] = [], n = 0; for (const c of cs) { if (n + size(c) > s.split.maxFacts && cur.length) { parts.push(cur); cur = []; n = 0; } cur.push(c); n += size(c); } if (cur.length) parts.push(cur); }
    else parts.push(cs);
    parts.forEach((p, i) => secs.push({
      name: parts.length > 1 ? `${label(kind)} ${i + 1}` : label(kind), kind, chapters: p.map((c) => c.title), scope: { include: [], exclude: [] }, train: [], tests: [], rounds: [],
      facts: p.reduce((a, c) => a + c.facts, 0), estFacts: p.reduce((a, c) => a + size(c), 0), words: p.reduce((a, c) => a + c.words, 0),
      registryGaps: p.filter((c) => c.registryGap).map((c) => `${c.title}: registry has ${c.facts} facts, the text about ${c.estFacts}`),
      why: parts.length > 1 ? `${total} facts of one kind of task, over the ${s.split.maxFacts} limit, so split in order` : `every chapter whose main task is: ${label(kind).toLowerCase()}`,
    }));
  }
  // merge sections under the minimum into the largest section, unless that would leave nothing
  const small = secs.filter((x) => x.estFacts < s.split.minFacts);
  if (small.length && secs.length > 1) {   // when every section is small, they all join the largest
    const big = [...secs].sort((a, b) => b.estFacts - a.estFacts)[0];
    for (const x of small) { if (x === big) continue; big.chapters.push(...x.chapters); big.facts += x.facts; big.estFacts += x.estFacts; big.words += x.words; big.registryGaps.push(...x.registryGaps); big.why += `; took in ${x.name} (${x.estFacts} facts, under the ${s.split.minFacts} minimum)`; }
    secs = secs.filter((x) => !small.includes(x) || x === big);
  }
  // keep paths and scope rules the user already set on a section of the same name
  for (const x of secs) { const old = s.sections.find((o) => o.name === x.name); if (old) Object.assign(x, { scope: old.scope, registry: old.registry, train: old.train, tests: old.tests, rounds: old.rounds, datasetDir: old.datasetDir }); }
  return { sections: secs, leftOut, chapters: ch };
}

// ── reorganize: one home per paragraph ──
export function reorganize(dir: string, s: Settings): { sections: { name: string; file: string; paragraphs: number; words: number; movedOut: number; movedIn: number; leftOut: number }[]; moves: { text: string; from: string; to: string }[] } {
  if (!s.sections.length) throw new Error("no sections yet: propose a split and save it first");
  const lines = readLines(s.source); const found = findChapters(lines);
  const span = (title: string, nth: number) => { const r = chapterSpans(found, lines.length, [title])[nth]; return r ? lines.slice(r[0], r[1]).join("\n") : ""; };
  const rx = (a: string[]) => a.map((p) => new RegExp(p, "i"));
  const scope = s.sections.map((x) => ({ inc: rx(x.scope.include), exc: rx(x.scope.exclude) }));
  const fits = (j: number, para: string) => !scope[j].exc.some((r) => r.test(para)) || scope[j].inc.some((r) => r.test(para));
  const claims = (j: number, para: string) => scope[j].inc.some((r) => r.test(para));
  const body: string[][] = s.sections.map(() => []); const moves: { text: string; from: string; to: string }[] = [];
  const stat = s.sections.map(() => ({ movedOut: 0, movedIn: 0, leftOut: 0 }));
  s.sections.forEach((sec, j) => {
    const seen = new Map<string, number>();
    for (const title of sec.chapters) {
      const nth = seen.get(title) ?? 0; seen.set(title, nth + 1);   // guides repeat titles such as "Configuration Parameters"
      body[j].push(`\n## ${title}\n`);
      for (const para of span(title, nth).split(/\n\s*\n/)) {
        if (!para.trim()) continue;
        if (fits(j, para)) { body[j].push(para); continue; }
        const home = s.split.oneHome ? s.sections.findIndex((_, k) => k !== j && claims(k, para)) : -1;
        if (home >= 0) { body[home].push(`<!-- moved from ${sec.name} > ${title} -->\n${para}`); stat[j].movedOut++; stat[home].movedIn++; moves.push({ text: para.slice(0, 160), from: sec.name, to: s.sections[home].name }); }
        else { stat[j].leftOut++; moves.push({ text: para.slice(0, 160), from: sec.name, to: "(left out: outside this section's scope)" }); }
      }
    }
  });
  const out = s.sections.map((sec, j) => {
    const d = join(dir, "sections", slug(sec.name)); mkdirSync(d, { recursive: true });
    const text = `# ${sec.name}\n\nSource: ${s.source}\nScope: include ${JSON.stringify(sec.scope.include)}, exclude ${JSON.stringify(sec.scope.exclude)}\n` + body[j].join("\n\n");
    writeFileSync(join(d, "source.md"), text);
    return { name: sec.name, file: join(d, "source.md"), paragraphs: body[j].length, words: words(text), ...stat[j] };
  });
  writeFileSync(join(dir, "sections", "moves.json"), JSON.stringify(moves, null, 1));
  return { sections: out, moves };
}

// ── coverage ──
async function readRows(file: string, each: (r: any) => void): Promise<number> {
  if (!existsSync(file)) return 0;
  if (/\.json$/.test(file)) { const a = JSON.parse(readFileSync(file, "utf8")); const arr = Array.isArray(a) ? a : a.items ?? a.rows ?? []; arr.forEach(each); return arr.length; }
  let n = 0; const xz = /\.xz$/.test(file) ? spawn("xz", ["-dc", file], { stdio: ["ignore", "pipe", "ignore"] }) : null;   // compressed train files stay compressed
  const rl = createInterface({ input: xz ? xz.stdout! : createReadStream(file), crlfDelay: Infinity });
  for await (const l of rl) { if (!l.trim()) continue; try { each(JSON.parse(l)); n++; } catch { /* skip bad line */ } }
  return n;
}
const answerOf = (r: any): string => r.answer ?? r.messages?.filter((m: any) => m.role === "assistant").map((m: any) => m.content).join("\n") ?? r.output ?? "";
const factIds = (r: any): string[] => (Array.isArray(r.fact_ids) ? r.fact_ids : typeof r.fact_ids === "string" ? r.fact_ids.replace(/[[\]' ]/g, "").split(",") : r.fact_id ? [r.fact_id] : []).map(String).filter(Boolean);
const keyFacts = (r: any): string[][] => { let k = r.key_facts; if (typeof k === "string") { try { k = JSON.parse(k.replace(/'/g, '"')); } catch { k = []; } } return Array.isArray(k) ? k.map((g: any) => (Array.isArray(g) ? g : [g]).map(String)) : []; };

export interface Coverage { name: string; facts: number; factsWithRows: number; factsAtTarget: number; rowsPerFact: number; rows: number; rowsWithFactIds: number; tests: { file: string; n: number; factsTested: number; pointsNotTaught: number; examples: string[] }[]; notes: string[] }
const cache = new Map<string, { key: string; v: Coverage }>();

export async function coverage(s: Settings, sec: SectionDef): Promise<Coverage> {
  const files = [sec.registry ?? s.registry, ...sec.train, ...sec.tests].filter(Boolean) as string[];
  const key = JSON.stringify([s.variables, s.targetRowsPerFact, sec, files.map((f) => (existsSync(f) ? statSync(f).mtimeMs : 0))]);
  const hit = cache.get(sec.name); if (hit && hit.key === key) return hit.v;
  const notes: string[] = [];
  const vars = s.variables.map((v) => new RegExp(v.pattern, "gi"));
  const squash = (t: string) => { for (const v of vars) t = t.replace(v, " "); return t.toLowerCase().replace(/[\s\-_.]+/g, ""); };
  let reg = readRegistry(sec.registry ?? s.registry);
  if (!sec.registry && reg.length && sec.chapters.length) {
    const lines = readLines(s.source); const found = findChapters(lines);
    const ranges = chapterSpans(found, lines.length, sec.chapters);
    const where = factLines(s, reg, lines); const unplaced = reg.filter((f) => (where.get(f.id) ?? -1) < 0).length;
    reg = reg.filter((f) => { const l = where.get(f.id) ?? -1; return ranges.some(([a, b]) => l >= a && l < b); });
    if (unplaced) notes.push(`${unplaced} registry facts could not be placed in the guide (quote not found), so they count in no section`);
  }
  const regIds = new Set(reg.map((f) => f.id));
  const perFact = new Map<string, number>(); const answers: string[] = []; let rows = 0, withIds = 0;
  for (const t of sec.train) {
    if (!existsSync(t)) { notes.push(`training file not found: ${t}`); continue; }
    await readRows(t, (r) => {
      const ids = factIds(r); if (ids.length) withIds++;
      if (reg.length && ids.length && !ids.some((id) => regIds.has(id))) return;   // a row about another section's facts
      rows++; for (const id of ids) perFact.set(id, (perFact.get(id) ?? 0) + 1); answers.push(squash(answerOf(r)));
    });
  }
  const ids = new Set(reg.map((f) => f.id));
  const counts = reg.length ? reg.map((f) => perFact.get(f.id) ?? 0) : [...perFact.values()];
  const facts = reg.length || perFact.size;
  if (!reg.length && perFact.size) notes.push("no registry: facts counted from the fact ids in the training rows");
  if (rows && !withIds) notes.push("training rows carry no fact_ids, so rows per fact cannot be counted");
  if (reg.length && sec.chapters.length) {
    const gaps = chapters(s).filter((c) => sec.chapters.includes(c.title) && c.registryGap);
    if (gaps.length) notes.push(`registry gap: ${gaps.map((c) => `${c.title} has ${c.facts} registry facts but about ${c.estFacts} in the text`).join("; ")}. Extract facts for these chapters before building.`);
  }
  const blob = answers.join("\n");
  const tests: Coverage["tests"] = [];
  for (const t of sec.tests) {
    if (!existsSync(t)) { notes.push(`test file not found: ${t}`); continue; }
    const tested = new Set<string>(); let n = 0, missing = 0; const ex: string[] = [];
    await readRows(t, (e) => {
      const eids = factIds(e);
      if (reg.length && eids.length && !eids.some((id) => ids.has(id))) return;   // a question on another section's facts
      n++; for (const id of eids) if (!reg.length || ids.has(id)) tested.add(id);
      const kf = keyFacts(e);
      if (kf.length && answers.length && !kf.every((g) => g.some((x) => { const q = squash(x); return !q || blob.includes(q); }))) { missing++; if (ex.length < 5) ex.push(String(e.original ?? e.question ?? "").slice(0, 140)); }
    });
    tests.push({ file: t, n, factsTested: tested.size, pointsNotTaught: missing, examples: ex });
  }
  const v: Coverage = { name: sec.name, facts, factsWithRows: counts.filter((c) => c > 0).length, factsAtTarget: counts.filter((c) => c >= s.targetRowsPerFact).length, rowsPerFact: facts ? Math.round((rows / facts) * 10) / 10 : 0, rows, rowsWithFactIds: withIds, tests, notes };
  cache.set(sec.name, { key, v });
  return v;
}

// ── rounds and scores ──
export interface RoundScore { name: string; file: string; found: boolean; trained?: string; base?: string; parts: { name: string; trained?: string; base?: string }[] }
const pct = (x: any) => (x == null ? undefined : typeof x === "string" ? x : `${x}%`);
export function readScores(name: string, file: string): RoundScore {
  const r: RoundScore = { name, file, found: existsSync(file), parts: [] };
  if (!r.found) return r;
  try {
    const j = JSON.parse(readFileSync(file, "utf8"));
    if (j.finetuned?.all) {          // score_kf.py
      const f = j.finetuned.all, b = j.base?.all; r.trained = `${f.acc}% (${f.correct}/${f.n})`; if (b) r.base = `${b.acc}% (${b.correct}/${b.n})`;
      for (const k of Object.keys(j.finetuned)) if (k.startsWith("set:")) r.parts.push({ name: k.slice(4), trained: `${j.finetuned[k].acc}%`, base: j.base?.[k] ? `${j.base[k].acc}%` : undefined });
    } else if (Object.values(j).some((v: any) => v && typeof v === "object" && "n" in v && "trained" in v)) {   // lookup job scores.json
      for (const [k, v] of Object.entries<any>(j)) r.parts.push({ name: k, trained: `${(100 * v.trained / v.n).toFixed(1)}% (${v.trained}/${v.n})`, base: v.base != null ? `${(100 * v.base / v.n).toFixed(1)}%` : undefined });
      r.trained = r.parts[0]?.trained; r.base = r.parts[0]?.base;
    } else {                          // flat summaries such as rescore.json
      const pick = (rx: RegExp) => { const e = Object.entries<any>(j).filter(([k]) => rx.test(k)); return e.find(([k]) => !/original|dropped|before/i.test(k)) ?? e[0]; };
      const t = pick(/trained|finetuned/i), b = pick(/base|untrained/i);
      r.trained = pct(t?.[1]); r.base = pct(b?.[1]);
      for (const [k, v] of Object.entries<any>(j)) if (typeof v !== "object") r.parts.push({ name: k, trained: String(v) });
    }
  } catch (e: any) { r.parts.push({ name: "error", trained: String(e?.message ?? e) }); }
  return r;
}
/** Score files under a folder (up to 4 levels), to fill a section's rounds. */
export function discoverRounds(root: string): { name: string; scores: string }[] {
  const out: { name: string; scores: string }[] = [];
  const walk = (d: string, depth: number) => {
    let names: string[] = []; try { names = readdirSync(d); } catch { return; }
    for (const n of names) {
      if (n === "node_modules" || n.startsWith(".")) continue;
      const p = join(d, n);
      if (/^(eval_scores|scores|rescore)\.json$/.test(n)) out.push({ name: relative(resolve(root), d) || basename(d), scores: p });
      else if (depth < 4 && isDir(p)) walk(p, depth + 1);
    }
  };
  walk(resolve(root), 0);
  return out;
}
const isDir = (p: string) => { try { return statSync(p).isDirectory(); } catch { return false; } };

// ── create datasets with the existing generators ──
export interface Job { id: string; section: string; command: string[]; log: string; pid?: number; started: string; status: "running" | "done" | "failed" | "dry-run"; code?: number | null }
const jobs: Job[] = [];
export function listJobs(): Job[] { return jobs.slice(-50); }

export function createDatasets(dir: string, s: Settings, opts: { sections?: string[]; dryRun?: boolean; profile?: string }): Job[] {
  const bin = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../bin/harness.mjs");
  const made: Job[] = [];
  for (const sec of s.sections) {
    if (opts.sections?.length && !opts.sections.includes(sec.name)) continue;
    const src = join(dir, "sections", slug(sec.name), "source.md");
    if (!existsSync(src)) throw new Error(`no reorganized text for ${sec.name}: run Reorganize first`);
    const out = sec.datasetDir || join(dir, "datasets", slug(sec.name), "round1");
    const args = [bin, "dataset", s.generator.command, src, "--out", out, "--guide", `${s.name} - ${sec.name}`];
    if (s.generator.agents.trim()) args.push("--agents", s.generator.agents.replace(/\s+/g, ""));
    if (opts.profile) args.push("--profile", opts.profile);
    mkdirSync(out, { recursive: true });
    const log = join(out, "generate.log");
    const job: Job = { id: `${Date.now().toString(36)}-${made.length}`, section: sec.name, command: [process.execPath, ...args], log, started: new Date().toISOString(), status: opts.dryRun ? "dry-run" : "running" };
    if (!opts.dryRun) {
      const fd = openSync(log, "a");
      const ch = spawn(process.execPath, args, { cwd: dir, detached: true, stdio: ["ignore", fd, fd] });
      job.pid = ch.pid; ch.on("exit", (code) => { job.code = code; job.status = code === 0 ? "done" : "failed"; }); ch.unref();
    }
    jobs.push(job); made.push(job);
  }
  return made;
}
export function tailLog(file: string, n = 40): string[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean).slice(-n);
}

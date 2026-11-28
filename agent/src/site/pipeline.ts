/**
 * Site pipeline for an open-source model (Flint 40B through the harness's OpenAI-compatible provider).
 * The harness does the work the model should not: it reads the page requirements from the spec, asks for one page at
 * a time, forces the reply into that page's schema (llama-server json_schema), checks every source URL against the
 * research file, renders the HTML with the theme, checks the HTML and runs the site checker. A page that fails is sent
 * back to the model with the exact problems. Optional: a browser check of every page, a check that every source link
 * still answers, and a git commit of the result.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { ChatRequest, ChatResponse } from "../providers/types.js";
import { buildSite, describeRequires, pageSchemaFor, saveSite, siteFromSpec, validate, type SiteBuildResult, type SiteInfo } from "./static-site.js";
import { contextFromName, foundTopics, loadResearch, norm, researchMarkdown, runResearch, type WebHit } from "./research.js";

export interface SiteDeps {
  chat(req: ChatRequest): Promise<ChatResponse>;
  progress?(stage: string, message: string): void;
  /** browser check of the built pages (script errors, missing files, empty pages); omitted = skipped */
  pageCheck?(root: string, pages: string[]): Promise<{ page: string; ok: boolean; problems: string[] }[]>;
  /** HTTP status of a URL (for --check-links); omitted = fetch with a timeout */
  probe?(url: string): Promise<number>;
  /** web search and page reading for research (--research); omitted = no research */
  search?(query: string, n: number): Promise<WebHit[]>;
  read?(url: string): Promise<string>;
  encyclopedia?(query: string, n: number): Promise<WebHit[]>;
}

export interface SitePipelineOptions {
  /** the design: the specification text (pages, requirements) */
  spec: string;
  /** the facts the pages may use; every source URL in a page must appear in this text */
  facts: string;
  outDir: string;
  maxAttempts?: number;   // model tries per page per round (default 3)
  maxFixRounds?: number;  // check-and-fix rounds after the first build (default 2)
  maxTokens?: number;     // per page reply (default 3000)
  signal?: AbortSignal;
  /** write every page again; by default a page whose saved content still passes is kept (a stopped run resumes) */
  fresh?: boolean;
  /** https address the site will live at: canonical links, og:url and sitemap.xml */
  baseUrl?: string;
  /** when the facts were gathered (default: a date on a "checked / gathered / research notes" line of the facts text) */
  factsChecked?: string;
  /** check that every cited source URL still answers (warnings in the report, not failures) */
  checkLinks?: boolean;
  /** commit the site to git in outDir (a repository is created there when outDir has none of its own) */
  commit?: boolean;
  /** pages to write again even if their saved content passes (slugs) */
  redo?: string[];
  /** after the build, look up on the web the names the site mentions without a source, then write again the pages that name them */
  research?: boolean;
  /** research names again even if an earlier run already looked them up */
  researchAgain?: boolean;
  /** what the site is about, added to each search (default: the site name) */
  researchContext?: string;
  /** today's date (YYYY-MM-DD), for the research's "checked" dates */
  today?: string;
}

export interface PageOutcome { slug: string; file: string; ok: boolean; attempts: number; problems: string[] }
export interface SitePipelineResult {
  ok: boolean; rounds: number; calls: number; seconds: number; pages: PageOutcome[]; problems: string[]; reportPath: string;
  warnings: string[]; commit?: string;
  /** names looked up on the web in this run, and how many facts each gave */
  researched?: { topic: string; facts: number }[];
}

/** The first JSON object in a model reply (fences and prose around it are ignored). */
export function extractJson(text: string): any {
  const t = text.replace(/^\s*```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const start = t.indexOf("{");
  if (start < 0) throw new Error("no JSON object in the reply");
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < t.length; i++) {
    const ch = t[i];
    if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}") { depth--; if (depth === 0) return JSON.parse(t.slice(start, i + 1)); }
  }
  throw new Error("the JSON object is cut off");
}

/** Every https URL written in the facts text: the only URLs a page may cite. */
export function allowedUrls(facts: string): Set<string> {
  const out = new Set<string>();
  for (const m of facts.matchAll(/https:\/\/[^\s)\]"'<>]+/g)) out.add(m[0].replace(/[.,;:]+$/, ""));
  return out;
}

/** When the facts were gathered: a YYYY-MM-DD date on a line that says so (checked, gathered, retrieved, accessed, research
 * notes), never just the first date in the file (that is usually a fact's own date). */
export function factsDateIn(text: string): string | undefined {
  for (const line of text.split("\n")) {
    if (!/checked|gathered|retrieved|accessed|research|notes|as of/i.test(line)) continue;
    const m = /\b(20\d{2}-\d{2}-\d{2})\b/.exec(line);
    if (m) return m[1];
  }
  return undefined;
}

/** Every number (2+ digits) written in a text: the figures and years a page may state. */
export function numbersIn(text: string): Set<string> {
  return new Set([...text.matchAll(/\d[\d,]*\d|\d{2,}/g)].map((m) => m[0].replace(/,/g, "")));
}

/** A figure or year on the page that is in neither the FACTS nor the SPEC was made up (or miscopied: "2010" for "2011"). */
export function numberProblems(content: any, allowed: Set<string>): string[] {
  const out: string[] = [];
  const walk = (v: any, path: string) => {
    if (typeof v === "string") {
      if (/\.url$/.test(path)) return;
      for (const n of numbersIn(v)) if (!allowed.has(n)) out.push(`${path}: the figure ${n} is not in the FACTS or the SPEC (got ${JSON.stringify(v.slice(0, 80))}); copy figures and years exactly, or leave this out`);
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
  };
  walk(content, "$");
  return out;
}

/** Edit distance (Levenshtein), for "did you mean" on a miscopied URL. */
function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/** The allowed URL on the same site closest to a miscopied one (measured: Flint wrote Toy_QCO.pdf, then Toy_QCO_order.pdf,
 * for Toy_QC_order.pdf); undefined when nothing is close. */
export function nearestUrl(url: string, allowed: Set<string>): string | undefined {
  let host = "";
  try { host = new URL(url).hostname.replace(/^www\./, ""); } catch { return undefined; }
  let best: string | undefined, bestD = Infinity;
  for (const a of allowed) {
    try { if (new URL(a).hostname.replace(/^www\./, "") !== host) continue; } catch { continue; }
    const d = distance(url, a);
    if (d < bestD) { best = a; bestD = d; }
  }
  return best && bestD <= Math.max(6, Math.round(url.length * 0.2)) ? best : undefined;
}

export function sourceProblems(content: any, allowed: Set<string>): string[] {
  const out: string[] = [];
  for (const s of content?.sources ?? []) {
    if (typeof s?.url !== "string" || allowed.has(s.url)) continue;
    const near = nearestUrl(s.url, allowed);
    out.push(near ? `sources: "${s.url}" is not in the facts file; the facts have "${near}": copy it exactly, letter for letter` : `sources: "${s.url}" is not a URL in the facts file; copy a URL from the facts`);
  }
  return out;
}

const SYSTEM = `You write the content of one page of a static website. Reply with ONE JSON object and nothing else, matching the schema you are given.
Rules:
- Use only facts from the FACTS section. If a topic has no fact there, do not write a fact about it: add a bullet "Not yet sourced: <topic>" instead.
- Names, places, categories and page structure may come from the SPEC; facts, figures, years and dates only from the FACTS, copied exactly.
- A "year" or "date" is the year the FACTS give for that very fact; if they give none, leave the item out (or write it as a section bullet without a year).
- Every item in "sources" must copy a URL that appears in the FACTS section, exactly. Never invent or change a URL.
- Write plain sentences in your own words. No HTML, no markdown, no links inside paragraphs.
- Keep each paragraph to two or three sentences.`;

function userPrompt(spec: string, facts: string, site: SiteInfo, slug: string, feedback?: { problems: string[]; previous: string }): string {
  const page = site.pages.find((p) => p.slug === slug)!;
  const needs = describeRequires(site, page);
  const head = `SITE: ${site.name}\nPAGE: ${page.file} (slug "${slug}", navigation label "${page.nav}").\nThe SPEC says about this page: ${page.about || "(nothing beyond its name)"}\nCover that, and nothing else.` +
    (needs.length ? `\nThis page must include these blocks (the site lays them out; you fill the data):\n- ${needs.join("\n- ")}` : "");
  const fix = feedback
    ? `\n\nYour previous reply had these problems. Fix all of them and reply with the whole JSON object again:\n- ${feedback.problems.join("\n- ")}\nPREVIOUS REPLY:\n${feedback.previous.slice(0, 4000)}`
    : "";
  // shared text first (the same for every page, so the server can reuse its cache), the page and its fixes last
  return `SPEC:\n${spec}\n\nFACTS:\n${facts}\n\n${head}${fix}`;
}

/** The schema without the harness's own "x-" keywords (servers turn a schema into a grammar and may reject unknown words). */
export function forServer(schema: any): any {
  if (Array.isArray(schema)) return schema.map(forServer);
  if (!schema || typeof schema !== "object") return schema;
  return Object.fromEntries(Object.entries(schema).filter(([k]) => !k.startsWith("x-")).map(([k, v]) => [k, forServer(v)]));
}

async function defaultProbe(url: string): Promise<number> {
  const go = async (method: string) => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 15000);
    try { return (await fetch(url, { method, redirect: "follow", signal: ctl.signal, headers: { "user-agent": "Mozilla/5.0 (site link check)" } })).status; }
    finally { clearTimeout(t); }
  };
  try { const s = await go("HEAD"); return s === 405 || s === 403 ? await go("GET") : s; } catch { return 0; }
}

/** git add + commit in outDir; a repository is created there first when outDir has none of its own. Returns the new commit or "". */
function commitSite(outDir: string, message: string): string {
  const git = (...a: string[]) => execFileSync("git", a, { cwd: outDir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  let top = "";
  try { top = git("rev-parse", "--show-toplevel"); } catch { /* not a repository */ }
  if (resolve(top || "/nonexistent") !== resolve(outDir)) git("init", "-q");
  // the report changes on every run (time, model calls): a rebuild that changed nothing else is not a new version
  if (!git("status", "--porcelain", "--", ".", ":(exclude)report.md") && git("rev-list", "--count", "--all").trim() !== "0") return "";
  git("add", "-A", ".");
  if (!git("status", "--porcelain")) return "";
  git("-c", "user.name=stitaP site build", "-c", "user.email=site-build@localhost", "commit", "-q", "-m", message);
  return git("rev-parse", "--short", "HEAD");
}

export async function runSitePipeline(o: SitePipelineOptions, deps: SiteDeps): Promise<SitePipelineResult> {
  const t0 = Date.now();
  const maxAttempts = o.maxAttempts ?? 3, maxFixRounds = o.maxFixRounds ?? 2, maxTokens = o.maxTokens ?? 3000;
  const contentDir = join(o.outDir, "content");
  mkdirSync(contentDir, { recursive: true });
  const site: SiteInfo = {
    ...siteFromSpec(o.spec),
    ...(o.baseUrl ? { baseUrl: o.baseUrl.replace(/\/+$/, "") } : {}),
    ...((o.factsChecked ?? factsDateIn(o.facts)) ? { factsChecked: o.factsChecked ?? factsDateIn(o.facts) } : {}),
  };
  saveSite(contentDir, site);
  // the FACTS: the research notes given, then what the harness's own research found (content/research.md)
  let facts = "", allowed = new Set<string>(), allowedNumbers = new Set<string>(), found: string[] = [];
  const loadFacts = () => {
    const r = loadResearch(contentDir);
    const extra = r ? researchMarkdown(r) : "";
    facts = extra ? `${o.facts.trimEnd()}\n\n${extra}` : o.facts;
    allowed = allowedUrls(facts);
    allowedNumbers = new Set([...numbersIn(facts), ...numbersIn(o.spec)]);
    found = foundTopics(r);
  };
  loadFacts();
  // which researched topics each page was written knowing about: a page that names a topic researched since is written again
  const usedPath = join(contentDir, "research-used.json");
  const used: Record<string, string[]> = existsSync(usedPath) ? (() => { try { return JSON.parse(readFileSync(usedPath, "utf8")); } catch { return {}; } })() : {};
  const newlyResearched = (slug: string): string[] => {
    const f = join(contentDir, `${slug}.json`);
    if (!found.length || !existsSync(f)) return [];
    const text = norm(readFileSync(f, "utf8"));
    return found.filter((t) => !(used[slug] ?? []).includes(t) && text.includes(norm(t)));
  };
  const attempts = new Map<string, number>();
  let calls = 0;
  const progress = (s: string, m: string) => deps.progress?.(s, m);
  const schemaOf = (slug: string) => pageSchemaFor(site, site.pages.find((p) => p.slug === slug)!);
  // the schema each saved page was written against: a page written under older rules is written again on resume
  const hashesPath = join(contentDir, "schemas.json");
  const hashes: Record<string, string> = existsSync(hashesPath) ? (() => { try { return JSON.parse(readFileSync(hashesPath, "utf8")); } catch { return {}; } })() : {};
  const hashOf = (slug: string) => createHash("sha256").update(JSON.stringify(schemaOf(slug))).digest("hex").slice(0, 16);

  /** One page (or sources.json): model reply → JSON → schema → URLs. Retries with the problems until it passes or attempts run out. */
  const fill = async (slug: string, feedback?: string[]): Promise<{ ok: boolean; problems: string[] }> => {
    const schema = schemaOf(slug);
    const file = join(contentDir, `${slug}.json`);
    let fb: { problems: string[]; previous: string } | undefined = feedback?.length ? { problems: feedback, previous: existsSync(file) ? readFileSync(file, "utf8") : "" } : undefined;
    let problems: string[] = [];
    for (let i = 0; i < maxAttempts; i++) {
      attempts.set(slug, (attempts.get(slug) ?? 0) + 1);
      calls++;
      progress("fill", `${slug}: attempt ${i + 1}`);
      let reply: ChatResponse;
      try {
        reply = await deps.chat({
          messages: [{ role: "system", content: SYSTEM }, { role: "user", content: userPrompt(o.spec, facts, site, slug, fb) }] as any,
          json: true, stream: false, temperature: 0.2, maxTokens, thinkingBudget: 512,
          schema: { name: `${slug.replace(/[^\w]/g, "_")}_page`, schema: forServer(schema) }, signal: o.signal,
        });
      } catch (e: any) {
        problems = [`model call failed: ${e?.message ?? e}`];
        fb = { problems, previous: "" };
        progress("fill", `${slug}: attempt ${i + 1} failed: ${problems[0]}`);
        continue;
      }
      if (reply.finishReason === "length") { problems = ["the reply was cut off at the token limit: keep the text shorter"]; fb = { problems, previous: reply.content }; progress("fill", `${slug}: attempt ${i + 1} rejected: cut off at the token limit`); continue; }
      let content: any;
      try { content = extractJson(reply.content); }
      catch (e: any) { problems = [`not valid JSON: ${e.message}`]; fb = { problems, previous: reply.content }; progress("fill", `${slug}: attempt ${i + 1} rejected: not valid JSON`); continue; }
      problems = validate(schema, content);
      if (slug !== "sources" && slug !== "about" && !problems.length && !(content.sources?.length)) problems.push("sources: at least one source link is needed");
      if (!problems.length) problems = [...sourceProblems(content, allowed), ...numberProblems(content, allowedNumbers)];
      if (!problems.length) {
        writeFileSync(file, JSON.stringify(content, null, 2) + "\n");
        hashes[slug] = hashOf(slug);
        writeFileSync(hashesPath, JSON.stringify(hashes, null, 2) + "\n");
        used[slug] = [...found];
        writeFileSync(usedPath, JSON.stringify(used, null, 2) + "\n");
        progress("fill", `${slug}: saved`);
        return { ok: true, problems: [] };
      }
      fb = { problems, previous: reply.content };
      progress("fill", `${slug}: attempt ${i + 1} rejected: ${problems.slice(0, 4).join("; ")}${problems.length > 4 ? ` (+${problems.length - 4} more)` : ""}`);
    }
    return { ok: false, problems };
  };

  /** A page saved by an earlier (stopped) run that still passes its schema and the URL check is kept. */
  const saved = (slug: string): boolean => {
    const file = join(contentDir, `${slug}.json`);
    if (o.fresh || o.redo?.includes(slug) || !existsSync(file)) return false;
    if (hashes[slug] !== hashOf(slug)) { progress("fill", `${slug}: written under different page rules; writing it again`); return false; }
    const fresh = newlyResearched(slug);
    if (fresh.length) { progress("fill", `${slug}: names ${fresh.join(", ")}, researched since it was written; writing it again`); return false; }
    try {
      const c = JSON.parse(readFileSync(file, "utf8"));
      return validate(schemaOf(slug), c).length === 0 && sourceProblems(c, allowed).length === 0 && numberProblems(c, allowedNumbers).length === 0;
    } catch { return false; }
  };
  // research: look up names without a source (not looked up before, unless researchAgain); true when new facts were found
  let researched: { topic: string; facts: number }[] | undefined;
  const researchNames = async (names: string[]): Promise<boolean> => {
    const before = loadResearch(contentDir);
    const todo = names.filter((t) => o.researchAgain ? !researched?.some((x) => x.topic === t) : !before?.topics[t]);
    const skipped = names.filter((t) => !todo.includes(t) && !researched?.some((x) => x.topic === t));
    if (skipped.length) progress("research", `already looked up in an earlier run (use --research-again to repeat): ${skipped.join(", ")}`);
    if (!todo.length) return false;
    if (!deps.search || !deps.read) { progress("research", "skipped: no web search available"); return false; }
    progress("research", `looking up ${todo.length} name(s) without a source: ${todo.join(", ")}`);
    const r = await runResearch({ topics: todo, context: o.researchContext ?? contextFromName(site.name), contentDir, checked: o.today ?? new Date().toISOString().slice(0, 10), signal: o.signal },
      { chat: deps.chat, search: deps.search, read: deps.read, encyclopedia: deps.encyclopedia, progress: deps.progress });
    calls += r.calls;
    researched = [...(researched ?? []), ...r.results.map((x) => ({ topic: x.topic, facts: x.findings.length }))];
    const n = found.length;
    loadFacts();
    return found.length > n;
  };
  // pages saved by an earlier run: research their unsourced names first, so each page is written once with the new facts
  if (o.research && !o.fresh && site.pages.some((p) => existsSync(join(contentDir, `${p.slug}.json`)))) {
    progress("research", "checking the saved pages for names without a source");
    await researchNames(buildSite({ contentDir, outDir: o.outDir, site }).unsourced);
  }

  const pending = new Map<string, string[]>();
  const kept = new Set<string>();
  for (const p of site.pages) {
    if (saved(p.slug)) { kept.add(p.slug); progress("fill", `${p.slug}: kept from an earlier run`); continue; }
    const r = await fill(p.slug);
    if (!r.ok) pending.set(p.slug, r.problems);
  }

  // browser check: problems a parser cannot see (a script error, a file the browser cannot load)
  const browserProblems = async (): Promise<Map<string, string[]>> => {
    const out = new Map<string, string[]>();
    if (!deps.pageCheck) return out;
    try {
      for (const r of await deps.pageCheck(o.outDir, site.pages.map((p) => p.file))) if (!r.ok) out.set(r.page.replace(/^.*\//, ""), r.problems.map((x) => `browser: ${x}`));
    } catch (e: any) { progress("check", `browser check skipped: ${e?.message ?? e}`); }
    return out;
  };
  const merge = async (b: SiteBuildResult) => {
    const br = await browserProblems();
    for (const pg of b.pages) for (const x of br.get(pg.file) ?? []) pg.problems.push(x);
    return b;
  };

  let build: SiteBuildResult = await merge(buildSite({ contentDir, outDir: o.outDir, site }));
  let rounds = 0;
  const fixRounds = async () => {
    for (let r = 0; r < maxFixRounds; r++) {
      const failing = build.pages.filter((p) => p.problems.length || pending.has(p.slug));
      if (!failing.length) break;
      rounds++;
      progress("fix", `round ${rounds}: ${failing.map((p) => p.slug).join(", ")}`);
      for (const pg of failing) {
        if (pg.slug === "sources") continue;
        const own = [...(pending.get(pg.slug) ?? []), ...pg.problems];
        if (own.length) { const x = await fill(pg.slug, own); if (x.ok) pending.delete(pg.slug); else pending.set(pg.slug, x.problems); }
      }
      // names without a source are listed on the sources page by the harness (buildSite); only other sources-page problems go back to the model
      const srcProblems = build.pages.find((p) => p.slug === "sources")?.problems ?? [];
      if (existsSync(join(contentDir, "sources.json")) && srcProblems.length) await fill("sources", srcProblems);
      build = await merge(buildSite({ contentDir, outDir: o.outDir, site }));
    }
  };
  await fixRounds();

  // research after the build: names the pages mention without a source, looked up and the pages naming them written again
  if (o.research) {
    const found0 = found.length;
    if (await researchNames(build.unsourced)) {
      const redo = site.pages.filter((p) => p.slug !== "sources").map((p) => ({ slug: p.slug, topics: newlyResearched(p.slug) })).filter((x) => x.topics.length);
      for (const x of redo) {
        const fb = [`The FACTS now have sourced facts about ${x.topics.join(", ")} (section "Automated research"). Use them for ${x.topics.length > 1 ? "these names" : "this name"}: replace any "Not yet sourced" for ${x.topics.length > 1 ? "them" : "it"}, and add the source URL from those facts to "sources".`];
        const y = await fill(x.slug, fb);
        if (y.ok) pending.delete(x.slug); else pending.set(x.slug, y.problems);
      }
      if (redo.length || found.length !== found0) { build = await merge(buildSite({ contentDir, outDir: o.outDir, site })); await fixRounds(); }
    }
  }

  // every cited source still answers? (a warning: the page is not wrong, the link may have moved)
  const warnings: string[] = [];
  if (o.checkLinks) {
    const urls = new Set<string>();
    for (const p of site.pages) {
      const f = join(contentDir, `${p.slug}.json`);
      if (p.slug !== "sources" && existsSync(f)) { try { for (const s of JSON.parse(readFileSync(f, "utf8")).sources ?? []) urls.add(s.url); } catch { /* reported by the build */ } }
    }
    progress("check", `checking ${urls.size} source link(s)`);
    for (const u of urls) {
      const status = await (deps.probe ?? defaultProbe)(u);
      if (!(status >= 200 && status < 400)) warnings.push(`source link ${u} answered ${status || "nothing (timeout or network)"}`);
    }
  }

  const pages: PageOutcome[] = build.pages.map((p) => {
    const extra = pending.get(p.slug) ?? [];
    const problems = [...p.problems, ...extra];
    return { slug: p.slug, file: p.file, ok: problems.length === 0, attempts: attempts.get(p.slug) ?? 0, problems };
  });
  const ok = pages.every((p) => p.ok) && build.ok;
  const seconds = Math.round((Date.now() - t0) / 1000);
  const reportPath = join(o.outDir, "report.md");
  const req = site.pages.filter((p) => p.requires?.blocks.length).map((p) => `- ${p.file}: ${p.requires!.blocks.join(", ")}${p.requires!.filterKeys?.length ? ` (filter by ${p.requires!.filterKeys.join(", ")})` : ""}`);
  const lines = [
    `# ${site.name}: build report`, "",
    `Result: ${ok ? "all pages pass the site checker" : "some pages still have problems"}. Fix rounds: ${rounds}. Model calls in this run: ${calls}. Time: ${seconds} s.${kept.size ? ` ${kept.size} page(s) were kept from an earlier run (their model calls are not counted here).` : ""}`, "",
    "| page | file | ok | attempts | problems |", "|---|---|---|---|---|",
    ...pages.map((p) => `| ${p.slug} | ${p.file} | ${p.ok ? "yes" : "no"} | ${kept.has(p.slug) && !p.attempts ? "kept" : p.attempts} | ${p.problems.length ? p.problems.join("; ").replace(/\|/g, "/") : ""} |`), "",
    ...(req.length ? ["## Blocks the spec asks for (required in each page's schema)", "", ...req, ""] : []),
    ...(researched?.length ? ["## Research in this run", "", ...researched.map((x) => `- ${x.topic}: ${x.facts ? `${x.facts} fact(s) kept` : "nothing found that the harness could check"}`), "", "Details, quotes and every page looked at: content/research.json.", ""] : []),
    ...(build.unsourced.length ? ["## Named on the site without a source", "", `Listed on the sources page as unverified${o.research ? "" : "; run with --research to look them up"}:`, "", ...build.unsourced.map((n) => `- ${n}`), ""] : []),
    "## Quality", "", ...build.quality.map((q) => `- ${q}`), `- browser check: ${deps.pageCheck ? "run on every page" : "not available (install Playwright to run it)"}`, "",
    ...(o.checkLinks ? ["## Source links", "", ...(warnings.length ? warnings.map((w) => `- ${w}`) : ["- every cited source answered"]), ""] : []),
    "## Checker output", "", "```", build.checkerOutput || "(none)", "```", "",
  ];
  writeFileSync(reportPath, lines.join("\n"));
  let commit: string | undefined;
  if (o.commit) {
    try { commit = commitSite(o.outDir, `site build: ${pages.filter((p) => p.ok).length}/${pages.length} pages pass${ok ? "" : " (problems listed in report.md)"}`) || undefined; progress("commit", commit ? `committed ${commit}` : "nothing to commit"); }
    catch (e: any) { warnings.push(`git commit failed: ${e?.message ?? e}`); }
  }
  return { ok, rounds, calls, seconds, pages, problems: pages.flatMap((p) => p.problems.map((x) => `${p.file}: ${x}`)), reportPath, warnings, ...(commit ? { commit } : {}), ...(researched ? { researched } : {}) };
}

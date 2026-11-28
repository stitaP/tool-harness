/**
 * Automated research for the site pipeline: the names a site mentions without a source are looked up on the web, and
 * the model turns what the pages say into facts the site may use.
 *
 * The harness does the searching, reading and checking; the model only reads short passages and writes facts:
 *  1. search "<topic> <context>" (the configured provider: the sandboxed browser on the Flint profile), drop junk sites
 *     and hits that do not name the topic, prefer encyclopedias, government and .org pages;
 *  2. read the best pages and keep only the sentences that name the topic (a few hundred tokens per page, not the page);
 *  3. ask the model for facts, each with a verbatim quote (schema-constrained JSON);
 *  4. keep a fact only if its quote is really in a passage about the topic and every figure in the fact is in the quote.
 * Verified facts go to content/research.json and content/research.md; the pipeline adds research.md to the FACTS, lists
 * the pages on the sources page, and writes again the pages that name a topic it now has facts for.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ChatRequest, ChatResponse } from "../providers/types.js";
import { extractJson, forServer, numbersIn } from "./pipeline.js";

export interface WebHit { title: string; url: string; snippet: string }

export interface ResearchDeps {
  chat(req: ChatRequest): Promise<ChatResponse>;
  search(query: string, n: number): Promise<WebHit[]>;
  /** readable text of a page */
  read(url: string): Promise<string>;
  /** an encyclopedia's own search (Wikipedia), tried when the web search finds too little */
  encyclopedia?(query: string, n: number): Promise<WebHit[]>;
  progress?(stage: string, message: string): void;
}

export interface Finding { fact: string; quote: string; url: string; title: string }
export interface TopicResearch {
  topic: string; query: string; checked: string;
  findings: Finding[];
  /** pages looked at and why each gave nothing (or how many facts it gave) */
  tried: { url: string; title: string; note: string }[];
}
export interface ResearchFile { context: string; topics: Record<string, TopicResearch> }

export interface ResearchOptions {
  topics: string[];
  /** what the site is about, added to every search and given to the model ("India handicraft toys") */
  context: string;
  contentDir: string;
  /** today's date, YYYY-MM-DD (when the pages were read) */
  checked: string;
  maxSources?: number;     // pages read per topic (default 3)
  maxFacts?: number;       // facts per topic (default 4)
  maxAttempts?: number;    // model tries per topic (default 2)
  passageChars?: number;   // text kept per page (default 1800)
  maxTokens?: number;      // per reply (default 1200)
  signal?: AbortSignal;
}

/** Sites that never hold facts about a subject: shops, social media, dictionaries, job and resume sites. */
const JUNK = /(^|\.)(amazon|flipkart|etsy|ebay|meesho|indiamart|alibaba|pinterest|facebook|instagram|youtube|tiktok|twitter|x|linkedin|quora|reddit|zety|indeed|naukri|glassdoor|dictionary\.cambridge|merriam-webster|dictionary|thesaurus|wiktionary|vocabulary)\.(com|org|in|co\.in|net)$/i;

const STOP = new Set(["the", "and", "for", "with", "from", "about", "india", "indian", "their", "this", "that", "what", "which"]);

/** lower case, accents removed, every run of non-letters/digits one space: "Kondapalli's  toys!" → "kondapalli s toys" */
export function norm(s: string): string {
  return ` ${s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
}

/** The words of the context worth matching ("India's Handicraft Toys" → handicraft, toy). */
export function contextWords(context: string): string[] {
  return [...new Set(norm(context).trim().split(" ").filter((w) => w.length >= 4 && !STOP.has(w)).map((w) => w.replace(/s$/, "")))];
}

/** "India's Handicraft Toys" → "India handicraft toys" (the site name as a search context). */
export function contextFromName(name: string): string {
  return name.replace(/['’]s\b/g, "").replace(/[^\p{L}\p{N}\s-]+/gu, " ").replace(/\s+/g, " ").trim();
}

const mentions = (text: string, topic: string) => norm(text).includes(norm(topic));

/** Search hits worth reading for a topic, best first: no junk sites, the topic named, encyclopedias and official pages first. */
export function rankHits(hits: WebHit[], topic: string, context: string): WebHit[] {
  const words = contextWords(context);
  const seen = new Set<string>();
  const scored: { h: WebHit; score: number }[] = [];
  for (const h of hits) {
    let host = "";
    try { host = new URL(h.url).hostname.replace(/^www\./, ""); } catch { continue; }
    if (!/^https:/.test(h.url) || JUNK.test(host) || seen.has(h.url)) continue;
    seen.add(h.url);
    const text = `${h.title} ${h.snippet} ${decodeURIComponent(h.url).replace(/[_/-]+/g, " ")}`;
    if (!mentions(text, topic)) continue;
    let score = 0;
    if (/wikipedia\.org$/.test(host)) score += 2;
    if (/\.(gov|nic)\.in$|\.gov$|^gov\.in$/.test(host)) score += 2;
    if (/\.(edu|ac\.in|ac\.uk)$/.test(host)) score += 2;
    if (/\.org$/.test(host)) score += 1;
    // the site's subject in the hit comes first ("Varanasi" alone finds the city and a film, "Varanasi toys" the craft);
    // among hits on the subject, the kind of site, then how many subject words
    const subj = words.filter((w) => norm(text).includes(` ${w}`)).length;
    score += (subj ? 100 : 0) + subj;
    scored.push({ h, score });
  }
  return scored.sort((a, b) => b.score - a.score).map((x) => x.h);
}

/** The hit names the site's subject (a context word) in its title, snippet or address. */
export function onSubject(h: WebHit, context: string): boolean {
  const t = norm(`${h.title} ${h.snippet} ${decodeURIComponent(h.url).replace(/[_/-]+/g, " ")}`);
  return contextWords(context).some((w) => t.includes(` ${w}`));
}

/** The sentences of a page that name the topic, each with its neighbours, best (most context words) first, then put back in
 * page order, up to maxChars. Windows are separated by " … ". */
export function passagesAbout(text: string, topic: string, context: string, maxChars: number): string[] {
  const sentences = text.replace(/\r/g, "").replace(/\[(\d+|citation needed|note \d+)\]/gi, "").split(/(?<=[.!?])\s+|\n+/).map((s) => s.replace(/\s+/g, " ").trim()).filter((s) => s.length > 2 && !/^(#|Source:|\(read in)/.test(s));
  const words = contextWords(context);
  const wins: { at: number; text: string; score: number }[] = [];
  for (let i = 0; i < sentences.length; i++) {
    if (!mentions(sentences[i], topic)) continue;
    const text = sentences.slice(Math.max(0, i - 1), i + 2).join(" ");
    wins.push({ at: i, text, score: words.filter((w) => norm(text).includes(` ${w}`)).length });
  }
  const chosen: typeof wins = [];
  let used = 0;
  const taken = new Set<number>();
  for (const w of [...wins].sort((a, b) => b.score - a.score || a.at - b.at)) {
    if ([w.at - 1, w.at, w.at + 1].some((x) => taken.has(x))) continue;   // overlapping window already in
    if (used + w.text.length > maxChars && chosen.length) continue;
    chosen.push(w); taken.add(w.at); used += w.text.length;
  }
  return chosen.sort((a, b) => a.at - b.at).map((w) => w.text.slice(0, maxChars));
}

interface Src { n: number; url: string; title: string; passages: string[] }

/** Why a proposed fact is not kept (empty: kept). */
export function findingProblems(f: { source: number; quote: string; fact: string }, sources: Src[], topic: string): string[] {
  const s = sources.find((x) => x.n === f.source);
  if (!s) return [`source ${f.source} does not exist`];
  const q = norm(f.quote);
  if (q.trim().length < 15) return ["the quote is too short"];
  const window = s.passages.find((p) => norm(p).includes(q));
  if (!window) return [`the quote is not in SOURCE ${f.source} word for word (got ${JSON.stringify(f.quote.slice(0, 80))}); copy the sentence exactly`];
  if (!mentions(window, topic)) return [`the quote is not about ${topic}`];
  // a table row ("Varanasi Wooden Lacquerware and Toys Handicraft Uttar Pradesh 2014–15") has no sentence to say what
  // its cells mean, and a model reads it wrongly (measured: "known for … during 2014–15"); only whole sentences count
  if (!/[.!?]["')\]]*\s*$/.test(f.quote.trim())) return [`the quote must be a whole sentence ending in a full stop (got ${JSON.stringify(f.quote.slice(0, 80))}); a table row or heading is not a source for a fact`];
  if (!mentions(f.fact, topic)) return [`the fact must name ${topic}`];
  const inQuote = numbersIn(window);
  const extra = [...numbersIn(f.fact)].filter((n) => !inQuote.has(n));
  if (extra.length) return [`the fact has ${extra.join(", ")}, which the quote does not (got ${JSON.stringify(f.fact.slice(0, 80))}); copy figures and years exactly`];
  return [];
}

const SYSTEM = `You collect facts from web page text for a website. Reply with ONE JSON object and nothing else, matching the schema.
Rules:
- "quote": copy one or two sentences from that SOURCE exactly, letter for letter.
- "fact": the same information as one plain sentence of your own that names the TOPIC. Every number and year in it must be in the quote.
- Only what the quote says. No outside knowledge.
- Only facts about the TOPIC that matter for the website. If the sources say nothing about that, reply {"facts": []}.
- No two facts alike.`;

function factSchema(nSources: number, maxFacts: number) {
  return {
    type: "object", additionalProperties: false, required: ["facts"],
    properties: {
      facts: {
        type: "array", maxItems: maxFacts,
        items: {
          type: "object", additionalProperties: false, required: ["source", "quote", "fact"],
          properties: {
            source: { type: "integer", minimum: 1, maximum: nSources },
            quote: { type: "string", minLength: 15, maxLength: 400 },
            fact: { type: "string", minLength: 15, maxLength: 240 },
          },
        },
      },
    },
  };
}

function prompt(topic: string, context: string, sources: Src[], maxFacts: number, feedback?: string[]): string {
  const blocks = sources.map((s) => `SOURCE ${s.n}: ${s.title} (${s.url})\n${s.passages.join(" … ")}`).join("\n\n");
  return `TOPIC: ${topic}\nTHE WEBSITE IS ABOUT: ${context}\nFind up to ${maxFacts} facts about ${topic} that matter for that website: what it is, where it is made, materials, how it is made, history with years, figures.\n\n${blocks}` +
    (feedback?.length ? `\n\nSome facts in your previous reply were not kept:\n- ${feedback.join("\n- ")}\nReply again with the whole JSON object.` : "");
}

export function loadResearch(contentDir: string): ResearchFile | undefined {
  const p = join(contentDir, "research.json");
  if (!existsSync(p)) return undefined;
  try { return JSON.parse(readFileSync(p, "utf8")); } catch { return undefined; }
}

/** Topics the research found facts for. */
export function foundTopics(r: ResearchFile | undefined): string[] {
  return r ? Object.values(r.topics).filter((t) => t.findings.length).map((t) => t.topic) : [];
}

/** research.json → the FACTS text the pages may use (only topics with verified facts). */
export function researchMarkdown(r: ResearchFile): string {
  const found = Object.values(r.topics).filter((t) => t.findings.length);
  if (!found.length) return "";
  const out = ["# Automated research", "", "Facts found by the harness on the web. Each was written from the quoted page text, and the harness checked the quote against the page.", ""];
  for (const t of found) {
    out.push(`## ${t.topic} (checked ${t.checked})`, "");
    const quotes = new Set<string>();
    for (const f of t.findings) if (!quotes.has(norm(f.quote)) && quotes.add(norm(f.quote))) out.push(`- ${f.fact}`, `  Quote: "${f.quote}"`, `  Source: [${f.title.replace(/[\[\]]/g, "")}](${f.url})`);
    out.push("");
  }
  return out.join("\n");
}

export function saveResearch(contentDir: string, r: ResearchFile): void {
  writeFileSync(join(contentDir, "research.json"), JSON.stringify(r, null, 2) + "\n");
  writeFileSync(join(contentDir, "research.md"), researchMarkdown(r));
}

/** Research each topic; results are merged into content/research.json (a topic researched again is replaced). */
export async function runResearch(o: ResearchOptions, deps: ResearchDeps): Promise<{ results: TopicResearch[]; calls: number }> {
  const maxSources = o.maxSources ?? 3, maxFacts = o.maxFacts ?? 4, maxAttempts = o.maxAttempts ?? 2, passageChars = o.passageChars ?? 1800;
  const progress = (m: string) => deps.progress?.("research", m);
  const file: ResearchFile = loadResearch(o.contentDir) ?? { context: o.context, topics: {} };
  file.context = o.context;
  const results: TopicResearch[] = [];
  let calls = 0;
  for (const topic of o.topics) {
    if (o.signal?.aborted) break;
    // queries from specific to broad; the next one only when the hits so far are not enough to read
    const words = contextWords(o.context);
    const queries = [`"${topic}" ${o.context}`, `"${topic}" ${words.join(" ")}`, `${topic} ${o.context}`];
    const res: TopicResearch = { topic, query: queries[0], checked: o.checked, findings: [], tried: [] };
    const raw: WebHit[] = [];
    let hits: WebHit[] = [];
    const add = (more: WebHit[]) => { for (const h of more) if (!raw.some((x) => x.url === h.url)) raw.push(h); hits = rankHits(raw, topic, o.context); };
    const enough = () => hits.filter((h) => onSubject(h, o.context)).length >= maxSources;
    for (const q of queries) {
      if (enough()) break;
      try { add(await deps.search(q, 10)); res.query = q; }
      catch (e: any) { if (o.signal?.aborted) throw e; res.tried.push({ url: "", title: "search", note: `search "${q}" failed: ${e?.message ?? e}` }); progress(`${topic}: search failed: ${e?.message ?? e}`); }
    }
    // an encyclopedia's own search finds the article even when a web search engine drifts (measured: Bing answered
    // "Kinnal India Handicraft Toys" with Malayalam pages about a bridge)
    if (!enough() && deps.encyclopedia) {
      for (const q of [`${topic} ${words.join(" ")}`, topic]) {
        try { add(await deps.encyclopedia(q, 5)); } catch (e: any) { if (o.signal?.aborted) throw e; }
        if (hits.some((h) => onSubject(h, o.context))) break;
      }
    }
    const skipped = raw.filter((h) => !hits.includes(h));
    if (skipped.length) res.tried.push({ url: "", title: "search", note: `${skipped.length} search result(s) skipped (shops, social or dictionary sites, not https, or not naming ${topic}), e.g. ${skipped.slice(0, 3).map((h) => h.url).join(", ")}` });
    progress(`${topic}: ${raw.length} search result(s), ${hits.length} worth reading${hits.length ? `: ${hits.slice(0, maxSources + 2).map((h) => h.url).join(", ")}` : ""}`);
    // read pages until enough of them say something about the topic
    const sources: Src[] = [];
    const words0 = contextWords(o.context);
    let reads = 0;
    for (const h of hits) {
      if (sources.length >= maxSources || reads >= maxSources * 2 + 1) break;   // bounded: a page read costs seconds in the browser
      reads++;
      let text = "";
      try { text = await deps.read(h.url); } catch (e: any) { if (o.signal?.aborted) throw e; res.tried.push({ url: h.url, title: h.title, note: `could not read: ${e?.message ?? e}` }); continue; }
      if (/^\S+\nHTTP [45]\d\d/.test(text)) { res.tried.push({ url: h.url, title: h.title, note: text.split("\n")[1] }); continue; }
      const passages = passagesAbout(text, topic, o.context, passageChars);
      if (!passages.length) { res.tried.push({ url: h.url, title: h.title, note: `the page does not name ${topic}` }); continue; }
      // a page about the place (or a film of the same name) is not a source for the craft: one passage must name the subject too
      if (words0.length && !passages.some((p) => words0.some((w) => norm(p).includes(` ${w}`)))) { res.tried.push({ url: h.url, title: h.title, note: `the page names ${topic} but not ${o.context}` }); continue; }
      sources.push({ n: sources.length + 1, url: h.url, title: h.title, passages });
    }
    if (!sources.length) {
      progress(`${topic}: no page about it could be read`);
      file.topics[topic] = res; saveResearch(o.contentDir, file); results.push(res);
      continue;
    }
    progress(`${topic}: reading ${sources.length} page(s): ${sources.map((s) => s.url).join(", ")}`);
    let feedback: string[] | undefined;
    const kept = new Map<string, Finding>();
    for (let i = 0; i < maxAttempts && kept.size < maxFacts; i++) {
      calls++;
      let reply: ChatResponse;
      try {
        reply = await deps.chat({
          messages: [{ role: "system", content: SYSTEM }, { role: "user", content: prompt(topic, o.context, sources, maxFacts, feedback) }] as any,
          json: true, stream: false, temperature: 0.1, maxTokens: o.maxTokens ?? 1200, thinkingBudget: 256,
          schema: { name: "research_facts", schema: forServer(factSchema(sources.length, maxFacts)) }, signal: o.signal,
        });
      } catch (e: any) {
        if (o.signal?.aborted) throw e;
        progress(`${topic}: model call failed: ${e?.message ?? e}`);
        feedback = undefined;
        continue;
      }
      let facts: any[] = [];
      try { facts = Array.isArray(extractJson(reply.content)?.facts) ? extractJson(reply.content).facts : []; }
      catch (e: any) { feedback = [`the reply was not valid JSON (${e.message})`]; progress(`${topic}: attempt ${i + 1}: not valid JSON`); continue; }
      const rejected: string[] = [];
      for (const f of facts) {
        if (typeof f?.quote !== "string" || typeof f?.fact !== "string") continue;
        const why = findingProblems({ source: Number(f.source), quote: f.quote, fact: f.fact }, sources, topic);
        if (why.length) { rejected.push(`fact ${JSON.stringify(f.fact.slice(0, 60))}: ${why.join("; ")}`); continue; }
        const key = norm(f.fact);
        const s = sources.find((x) => x.n === Number(f.source))!;
        if ([...kept.values()].some((k) => norm(k.quote) === norm(f.quote))) continue;   // the same sentence said twice
        if (!kept.has(key) && kept.size < maxFacts) kept.set(key, { fact: f.fact.trim(), quote: f.quote.trim(), url: s.url, title: s.title });
      }
      progress(`${topic}: attempt ${i + 1}: ${facts.length} proposed, ${kept.size} kept${rejected.length ? `, rejected: ${rejected.slice(0, 3).join(" | ")}` : ""}`);
      if (!rejected.length || !facts.length) break;   // nothing to fix, or the model says the pages hold nothing
      feedback = rejected;
    }
    res.findings = [...kept.values()];
    for (const s of sources) res.tried.push({ url: s.url, title: s.title, note: `${res.findings.filter((f) => f.url === s.url).length} fact(s)` });
    file.topics[topic] = res;
    saveResearch(o.contentDir, file);
    results.push(res);
  }
  return { results, calls };
}

/**
 * Stack choice for a site: which front-end framework and which headless CMS from the template catalog.
 *
 * The harness narrows the catalog to packs that can take pushed content (each has a content adapter: a front-end
 * renders the harness's page blocks from the CMS API, a CMS has the matching content model), that fit the site
 * kind and the memory budget. The model then picks from that shortlist only (schema enum) and says why; the harness
 * checks that the front-end can read the chosen CMS. A reply that is not usable falls back to the best-scored pair,
 * so the step always ends with a working choice (recorded in content/stack.json with who made it).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ChatRequest, ChatResponse } from "../providers/types.js";
import { loadCatalog, TEMPLATES_DIR, type TemplateEntry } from "../tools/sitetemplate.js";
import { extractJson, forServer } from "./pipeline.js";
import { siteFromSpec } from "./static-site.js";

export type SiteKind = "content" | "blog" | "docs" | "store" | "portal";
export const SITE_KINDS: SiteKind[] = ["content", "blog", "docs", "store", "portal"];

/** The content-pack part of a catalog entry (templates/catalog.json "content"). */
export interface ContentInfo {
  role: "frontend" | "cms";
  /** site kinds the pack suits */
  fits: SiteKind[];
  /** front-ends: the CMS packs whose API the adapter reads */
  reads?: string[];
  /** memory to install and build (front-end) or to run (CMS), MB */
  memory_mb: number;
  /** one line on how it looks / what it offers, shown to the model */
  looks: string;
  /** folder under templates/packs/ with the adapter (front-end) or content model (CMS) */
  adapter: string;
}
export interface ContentPack extends ContentInfo { id: string; title: string; license: string; framework: string }

export interface StackChoice {
  kind: SiteKind; frontend: string; cms: string; reason: string;
  /** "model": the model's pick passed the checks; "fallback": the harness picked (the model's reply is in note) */
  by: "model" | "fallback";
  note?: string;
  candidates: { frontends: string[]; cms: string[] };
}

/** Catalog entries that can take pushed content: they declare "content" and their adapter folder exists. */
export function contentPacks(catalog: TemplateEntry[] = loadCatalog(), packsDir = join(TEMPLATES_DIR, "packs")): ContentPack[] {
  const out: ContentPack[] = [];
  for (const t of catalog as (TemplateEntry & { content?: ContentInfo })[]) {
    if (!t.content?.adapter || !existsSync(join(packsDir, t.content.adapter))) continue;
    out.push({ ...t.content, id: t.id, title: t.title, license: t.license, framework: t.framework });
  }
  return out;
}

/** What kind of site the spec describes (word evidence; "content" when nothing else stands out). */
export function siteKind(spec: string): SiteKind {
  const s = spec.toLowerCase();
  const score: Record<SiteKind, number> = { content: 1, blog: 0, docs: 0, store: 0, portal: 0 };
  const count = (re: RegExp) => (s.match(re) ?? []).length;
  score.store += 2 * count(/\b(cart|checkout|buy|price|product|order|shop|store|payment)s?\b/g);
  score.blog += 2 * count(/\b(blog|post|article|author|rss|newsletter)s?\b/g);
  score.docs += 2 * count(/\b(documentation|docs|api reference|guide|tutorial|changelog)\b/g);
  score.portal += 2 * count(/\b(login|sign in|account|dashboard|member|portal|loan|apply)s?\b/g);
  score.content += count(/\b(facts?|sources?|history|timeline|gallery|about|craft|figures?)\b/g);
  return SITE_KINDS.reduce((a, b) => (score[b] > score[a] ? b : a), "content" as SiteKind);
}

/** Front-ends and CMSs that suit the kind and fit the memory budget (front-end build + CMS run together). */
export function shortlist(packs: ContentPack[], kind: SiteKind, budgetMb: number): { frontends: ContentPack[]; cms: ContentPack[]; pairs: [ContentPack, ContentPack][] } {
  const fe = packs.filter((p) => p.role === "frontend" && p.fits.includes(kind));
  const cms = packs.filter((p) => p.role === "cms" && p.fits.includes(kind));
  const pairs: [ContentPack, ContentPack][] = [];
  for (const f of fe) for (const c of cms) if (f.reads?.includes(c.id) && f.memory_mb + c.memory_mb <= budgetMb) pairs.push([f, c]);
  const used = (role: "f" | "c") => new Set(pairs.map((p) => (role === "f" ? p[0] : p[1]).id));
  return { frontends: fe.filter((p) => used("f").has(p.id)), cms: cms.filter((p) => used("c").has(p.id)), pairs };
}

/** The harness's own pick: the lightest pair that suits the kind (fewest MB, then catalog order). */
function fallbackPair(pairs: [ContentPack, ContentPack][]): [ContentPack, ContentPack] {
  return [...pairs].sort((a, b) => (a[0].memory_mb + a[1].memory_mb) - (b[0].memory_mb + b[1].memory_mb))[0];
}

const SYSTEM = `You choose the technology for a website. Reply with ONE JSON object and nothing else, matching the schema.
Pick the front-end framework and the headless CMS from the lists you are given, the pair that best fits the SPEC: how the site should look and what its pages need. Only pairs where the front-end reads that CMS work. Say why in one or two sentences.`;

export interface StackOptions {
  spec: string;
  /** memory available for the CMS and the front-end build together, MB (default 4096) */
  budgetMb?: number;
  catalog?: TemplateEntry[];
  packsDir?: string;
  /** the look the owner wants (from `site look <url>`): the choice favours the pack that can carry it */
  look?: string;
  signal?: AbortSignal;
}

export async function chooseStack(o: StackOptions, deps: { chat(req: ChatRequest): Promise<ChatResponse>; progress?(stage: string, m: string): void }): Promise<StackChoice> {
  const site = siteFromSpec(o.spec);
  const kind = siteKind(o.spec);
  const budget = o.budgetMb ?? 4096;
  const sl = shortlist(contentPacks(o.catalog, o.packsDir), kind, budget);
  if (!sl.pairs.length) throw new Error(`no front-end and CMS pair in the catalog suits a ${kind} site within ${budget} MB (packs need a content adapter under templates/packs/)`);
  const candidates = { frontends: sl.frontends.map((p) => p.id), cms: sl.cms.map((p) => p.id) };
  const line = (p: ContentPack) => `- ${p.id}: ${p.title}. ${p.looks}. Needs about ${p.memory_mb} MB.${p.reads ? ` Reads: ${p.reads.filter((r) => candidates.cms.includes(r)).join(", ")}.` : ""}`;
  const user = `SITE: ${site.name} (a ${kind} site, pages: ${site.pages.map((p) => p.file).join(", ")})\n\nSPEC:\n${o.spec}\n\nFRONT-END FRAMEWORKS:\n${sl.frontends.map(line).join("\n")}\n\nHEADLESS CMS:\n${sl.cms.map(line).join("\n")}${o.look ? `\n\nTHE LOOK THE OWNER WANTS (pick the front-end that can carry it best):\n${o.look}` : ""}`;
  const schema = {
    type: "object", additionalProperties: false, required: ["frontend", "cms", "reason"],
    properties: { frontend: { type: "string", enum: candidates.frontends }, cms: { type: "string", enum: candidates.cms }, reason: { type: "string", minLength: 20, maxLength: 300 } },
  };
  let note = "";
  for (let i = 0; i < 2; i++) {
    try {
      const reply = await deps.chat({
        messages: [{ role: "system", content: SYSTEM }, { role: "user", content: note ? `${user}\n\nYour previous choice was not usable: ${note}. Choose again.` : user }] as any,
        json: true, stream: false, temperature: 0.2, maxTokens: 400, thinkingBudget: 256, schema: { name: "stack_choice", schema: forServer(schema) }, signal: o.signal,
      });
      const c = extractJson(reply.content);
      const pair = sl.pairs.find(([f, m]) => f.id === c.frontend && m.id === c.cms);
      if (pair && typeof c.reason === "string" && c.reason.trim().length >= 20) {
        deps.progress?.("stack", `model chose ${c.frontend} + ${c.cms}: ${c.reason}`);
        return { kind, frontend: c.frontend, cms: c.cms, reason: c.reason.trim(), by: "model", candidates };
      }
      note = !candidates.frontends.includes(c.frontend) || !candidates.cms.includes(c.cms) ? `"${c.frontend}" + "${c.cms}" is not on the lists` : pair ? "the reason is missing" : `${c.frontend} cannot read ${c.cms}`;
    } catch (e: any) {
      if (o.signal?.aborted) throw e;
      note = `no usable reply (${e?.message ?? e})`;
    }
    deps.progress?.("stack", `choice ${i + 1} not usable: ${note}`);
  }
  const [f, c] = fallbackPair(sl.pairs);
  return { kind, frontend: f.id, cms: c.id, reason: `the lightest pair that suits a ${kind} site (${f.memory_mb + c.memory_mb} MB)`, by: "fallback", note, candidates };
}

export function saveStack(contentDir: string, s: StackChoice): void {
  writeFileSync(join(contentDir, "stack.json"), JSON.stringify(s, null, 2) + "\n");
}
export function loadStack(contentDir: string): StackChoice | undefined {
  const p = join(contentDir, "stack.json");
  try { return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : undefined; } catch { return undefined; }
}

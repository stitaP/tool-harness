/**
 * static-content pack: a multi-page static site built from content files (one JSON file per page).
 * The model (or a person) writes only the content JSON; this module turns the spec into page requirements, validates
 * the content against each page's schema, renders the HTML with the pack's theme (cards, filterable grid, facts strip,
 * timeline), writes the shared CSS/JS, robots.txt, a 404 page and (with a base URL) a sitemap and og:url tags, checks the HTML
 * structure and runs the site checker (tests/check_site.py). No model call here.
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** Structured blocks a page can be asked for. The model fills their data; the theme decides their layout. */
export type BlockKind = "facts" | "cards" | "grid" | "timeline";
export interface PageRequires { blocks: BlockKind[]; filterKeys?: string[]; factYears?: boolean }
export interface PageSpec { slug: string; file: string; nav: string; /** what the spec says about the page */ about?: string; requires?: PageRequires }
export interface SiteInfo { name: string; pages: PageSpec[]; /** https://example.org (no trailing slash): enables canonical links and the sitemap */ baseUrl?: string; /** when the facts were gathered (shown next to every source) */ factsChecked?: string }

/** The pages of the India-toy-crafts example (kept for reference and older callers). */
export const EXAMPLE_SITE: SiteInfo = {
  name: "India's Handicraft Toys",
  pages: [
    { slug: "index", file: "index.html", nav: "Home" },
    { slug: "crafts", file: "crafts.html", nav: "All crafts" },
    { slug: "wooden", file: "wooden.html", nav: "Wooden toys" },
    { slug: "clay", file: "clay.html", nav: "Clay toys" },
    { slug: "puppets", file: "puppets.html", nav: "Puppets" },
    { slug: "industry", file: "industry.html", nav: "Industry" },
    { slug: "sources", file: "sources.html", nav: "Sources" },
    { slug: "about", file: "about.html", nav: "About" },
  ],
};

/**
 * What a page's line in the spec asks for, read with plain patterns: "filterable grid (filter by material and state)",
 * "cards linking to ...", "a timeline", "facts strip" / "sector facts" / "figures" (with "year": every fact has a year).
 */
export function requirementsFor(line: string): PageRequires {
  const l = line.toLowerCase();
  const blocks: BlockKind[] = [];
  let filterKeys: string[] | undefined;
  if (/filterable|filter by|filtered by/.test(l)) {
    blocks.push("grid");
    const m = /filter(?:able|ed)?[^()]*?\bby ([a-z ,/-]+?)(?:\)|;|\.|$|,? each|,? with)/.exec(l);
    if (m) filterKeys = m[1].split(/,|\band\b|\bor\b|\//).map((s) => s.trim().replace(/[^a-z-]/g, "")).filter(Boolean);
  }
  if (/\bcards?\b/.test(l) && !blocks.includes("grid")) blocks.push("cards");
  if (/\btimeline\b/.test(l)) blocks.push("timeline");
  if (/facts? strip|key facts|sector facts|\bfigures?\b|statistics|\bnumbers\b/.test(l)) blocks.push("facts");
  const factYears = blocks.includes("facts") && /\byears?\b/.test(l);
  return { blocks, ...(filterKeys?.length ? { filterKeys } : {}), ...(factYears ? { factYears } : {}) };
}

/** The site's name (the spec's first heading, before any dash), its pages (every .html file in its "Pages" section, in
 * order) and what each page's line asks for. */
export function siteFromSpec(spec: string): SiteInfo {
  const name = ((/^#\s+(.+)$/m.exec(spec)?.[1]) ?? "Website").split(/\s+[—–-]\s+/)[0].trim();
  const lines = spec.split("\n");
  const at = lines.findIndex((l) => /^##\s+Pages\b/i.test(l));
  const end = at < 0 ? -1 : (() => { const n = lines.slice(at + 1).findIndex((l) => /^##\s/.test(l)); return n < 0 ? lines.length : at + 1 + n; })();
  const section = at < 0 ? [] : lines.slice(at + 1, end);
  const pages: PageSpec[] = [];
  for (const line of section) {
    for (const m of line.matchAll(/`([\w.-]+\.html)`|\b([\w-]+\.html)\b/g)) {
      const file = m[1] ?? m[2];
      if (pages.some((p) => p.file === file)) continue;
      const slug = file.replace(/\.html$/, "").replace(/[^\w-]/g, "-");
      const nav = slug === "index" ? "Home" : slug.replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase());
      const about = line.replace(/^\s*(\d+\.|[-*])\s*/, "").trim();
      pages.push({ slug, file, nav, about, requires: requirementsFor(about) });
    }
  }
  if (!pages.length) throw new Error('the spec has no pages: add a "## Pages" section that names each .html file');
  if (!pages.some((p) => p.file === "index.html")) pages.unshift({ slug: "index", file: "index.html", nav: "Home", requires: { blocks: [] } });
  return { name, pages };
}

export function saveSite(contentDir: string, site: SiteInfo): void {
  mkdirSync(contentDir, { recursive: true });
  writeFileSync(join(contentDir, "site.json"), JSON.stringify(site, null, 2) + "\n");
}

export function loadSite(contentDir: string): SiteInfo | null {
  const p = join(contentDir, "site.json");
  if (!existsSync(p)) return null;
  const j = JSON.parse(readFileSync(p, "utf8"));
  return Array.isArray(j?.pages) && j.pages.length ? j : null;
}

// ---------- schemas ----------

const text = (minLength: number, maxLength?: number) => ({ type: "string", minLength, ...(maxLength ? { maxLength } : {}) });

const linkItem = {
  type: "object", additionalProperties: false, required: ["label", "url"],
  properties: { label: text(5), url: { type: "string", pattern: "^https://" } },
};

const section = {
  type: "object", additionalProperties: false, required: ["heading", "paragraphs"],
  properties: {
    heading: text(2),
    paragraphs: { type: "array", items: text(20) },
    bullets: { type: "array", items: text(3) },
  },
};

const head = {
  title: text(5, 70),
  description: text(40, 160),
  h1: text(3, 90),
  intro: text(40),
};

const baseRequired = ["title", "description", "h1", "intro", "sections", "sources"];
const baseProps = {
  ...head,
  sections: { type: "array", minItems: 1, maxItems: 10, items: section },
  sources: { type: "array", items: linkItem },
};

/** Content page with no required blocks (kept for callers that do not know the page). */
export const pageSchema = { type: "object", additionalProperties: false, required: baseRequired, properties: baseProps };

/** Sources page: its link list is built from every other page's sources; this file holds the intro and the pending list. */
export const sourcesPageSchema = {
  type: "object", additionalProperties: false,
  required: ["title", "description", "h1", "intro", "sections"],
  properties: { ...head, sections: { type: "array", minItems: 1, maxItems: 10, items: section } },
};

export const keyName = (k: string) => k.toLowerCase().replace(/[^a-z0-9-]/g, "");

function blockSchema(kind: BlockKind, site: SiteInfo, page: PageSpec): any {
  const block = (items: any, minItems: number, maxItems: number) => ({
    type: "object", additionalProperties: false, required: ["items"],
    properties: { heading: text(2, 60), items: { type: "array", minItems, maxItems, items } },
  });
  if (kind === "facts") {
    return block({
      type: "object", additionalProperties: false, required: ["label", "value", ...(page.requires?.factYears ? ["year"] : [])],
      properties: { label: text(3, 120), value: text(1, 100), year: { type: "string", pattern: "^\\d{4}(-\\d{2})?$", "x-years": true } },
    }, 1, 8);
  }
  if (kind === "cards") {
    const others = site.pages.filter((p) => p.slug !== page.slug).map((p) => p.file);
    return block({
      type: "object", additionalProperties: false, required: ["title", "text", "link"],
      properties: { title: text(3, 60), text: text(20, 240), link: { type: "string", enum: others } },
    }, 2, 12);
  }
  if (kind === "grid") {
    const keys = (page.requires?.filterKeys ?? []).map(keyName).filter(Boolean);
    return block({
      type: "object", additionalProperties: false, required: ["title", "summary", ...keys],
      properties: { title: text(3, 60), summary: text(20, 240), ...Object.fromEntries(keys.map((k) => [k, text(2, 40)])) },
    }, 3, 40);
  }
  return block({
    type: "object", additionalProperties: false, required: ["date", "text"],
    properties: { date: { type: "string", pattern: "^\\d{4}(-\\d{2}(-\\d{2})?)?$", "x-years": true }, text: text(10, 240) },
  }, 1, 20);
}

/** The schema for one page: the base fields plus every block the spec asks this page for (required). */
export function pageSchemaFor(site: SiteInfo, page: PageSpec): any {
  if (page.slug === "sources") return sourcesPageSchema;
  const blocks = page.requires?.blocks ?? [];
  return {
    type: "object", additionalProperties: false,
    required: [...baseRequired, ...blocks],
    properties: { ...baseProps, ...Object.fromEntries(blocks.map((b) => [b, blockSchema(b, site, page)])) },
  };
}

/** The page's requirements in words, for the model's prompt and the kanban card. */
export function describeRequires(site: SiteInfo, page: PageSpec): string[] {
  const out: string[] = [];
  for (const b of page.requires?.blocks ?? []) {
    if (b === "facts") out.push(`"facts": key facts taken from the FACTS section only (label; value = a short figure or phrase, under 60 characters${page.requires?.factYears ? "; year" : ""})`);
    if (b === "cards") out.push(`"cards": one card per related page (title, text, link = one of ${site.pages.filter((p) => p.slug !== page.slug).map((p) => p.file).join(", ")})`);
    if (b === "grid") out.push(`"grid": one item per entry the SPEC names for this page (title, summary${(page.requires?.filterKeys ?? []).map((k) => `, ${keyName(k)}`).join("")}); the reader filters by ${(page.requires?.filterKeys ?? []).join(" and ") || "nothing"}, so give each a real value: take it from the SPEC when it lists one (the group an entry is listed under, the place in brackets), and keep the same spelling for the same value`);
    if (b === "timeline") out.push(`"timeline": dated events from the FACTS section only (date as YYYY, YYYY-MM or YYYY-MM-DD; leave out anything the FACTS give no year for)`);
  }
  return out;
}

export interface Block<T> { heading?: string; items: T[] }
export interface PageContent {
  title: string; description: string; h1: string; intro: string;
  sections: { heading: string; paragraphs?: string[]; bullets?: string[]; links?: { label: string; url: string }[] }[];
  sources?: { label: string; url: string }[];
  facts?: Block<{ label: string; value: string; year?: string }>;
  cards?: Block<{ title: string; text: string; link: string }>;
  grid?: Block<{ title: string; summary: string; [k: string]: string }>;
  timeline?: Block<{ date: string; text: string }>;
}

const PATTERN_WORDS: Record<string, string> = {
  "^https://": "must be an https:// address",
  "^\\d{4}(-\\d{2})?$": "must be a year (2020) or a fiscal year (2023-24); write a range or a vague time in the label instead",
  "^\\d{4}(-\\d{2}(-\\d{2})?)?$": "must be a date: 2020, 2020-09 or 2020-09-01 (one date, not a range; an event without a date from the FACTS does not belong in the timeline)",
};

/** Validation of the JSON Schema subset the pack uses: type, required, properties, additionalProperties, items, min/max items and length, pattern, enum. */
export function validate(schema: any, value: any, path = "$"): string[] {
  if (schema.type === "object") {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return [`${path}: expected an object`];
    const errs: string[] = [];
    for (const k of schema.required ?? []) if (!(k in value)) errs.push(`${path}.${k}: required`);
    for (const k of Object.keys(value)) {
      if (schema.properties?.[k]) errs.push(...validate(schema.properties[k], value[k], `${path}.${k}`));
      else if (schema.additionalProperties === false) errs.push(`${path}.${k}: not allowed`);
    }
    return errs;
  }
  if (schema.type === "array") {
    if (!Array.isArray(value)) return [`${path}: expected a list`];
    const errs: string[] = [];
    if (schema.minItems !== undefined && value.length < schema.minItems) errs.push(`${path}: needs at least ${schema.minItems} item(s)`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errs.push(`${path}: at most ${schema.maxItems} item(s)`);
    value.forEach((v, i) => errs.push(...validate(schema.items, v, `${path}[${i}]`)));
    return errs;
  }
  if (schema.type === "string") {
    if (typeof value !== "string") return [`${path}: expected text`];
    const errs: string[] = [];
    if (schema.minLength !== undefined && value.trim().length < schema.minLength) errs.push(`${path}: at least ${schema.minLength} characters`);
    // a server grammar stops a string at maxLength mid-word, so a value AT the limit is almost always cut off
    if (schema.maxLength !== undefined && value.length >= schema.maxLength) errs.push(`${path}: reaches the ${schema.maxLength}-character limit, so it is cut off (got ${JSON.stringify(value.slice(-30))}); say it in fewer words`);
    // say what is wrong in words, with the value that was given: a model fixes "got ..." far better than a bare regex
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) errs.push(`${path}: ${PATTERN_WORDS[schema.pattern] ?? `must match ${schema.pattern}`} (got ${JSON.stringify(value.slice(0, 80))})`);
    // x-years: the leading 4-digit year must be a real year for this site (not 0003 for "3rd century BCE")
    const y = schema["x-years"] && /^(\d{4})/.exec(value)?.[1];
    if (y && (Number(y) < 1000 || Number(y) > new Date().getFullYear() + 1)) errs.push(`${path}: ${y} is not a plausible year here (got ${JSON.stringify(value)}); leave out an event or figure whose year the FACTS do not give`);
    if (schema.enum && !schema.enum.includes(value)) errs.push(`${path}: must be one of ${schema.enum.join(", ")} (got ${JSON.stringify(value.slice(0, 80))})`);
    return errs;
  }
  return [];
}

// ---------- theme ----------

/** Theme colours; the CSS is built from them and their contrast is measured (WCAG). */
export const THEME = { ink: "#1d1d1b", paper: "#fbf8f1", accent: "#7a3e12", muted: "#4a4a46", focus: "#0b5cad", line: "#d8d2c4", card: "#ffffff" };

/** WCAG contrast ratio of two #rrggbb colours. */
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Text/background pairs the theme uses, with their contrast; each must reach 4.5:1 (WCAG AA, normal text). */
export function themeContrast(): { pair: string; ratio: number; ok: boolean }[] {
  const pairs: [string, string, string][] = [
    ["body text on page", THEME.ink, THEME.paper], ["links on page", THEME.accent, THEME.paper], ["muted text on page", THEME.muted, THEME.paper],
    ["text on cards", THEME.ink, THEME.card], ["links on cards", THEME.accent, THEME.card], ["focus ring on page (3:1 needed)", THEME.focus, THEME.paper],
  ];
  return pairs.map(([pair, fg, bg]) => {
    const ratio = Math.round(contrast(fg, bg) * 100) / 100;
    return { pair, ratio, ok: ratio >= (pair.includes("3:1") ? 3 : 4.5) };
  });
}

const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const valueKey = (v: string) => String(v).toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

function linkList(links: { label: string; url: string }[]): string {
  return `<ul>${links.map((l) => `<li><a href="${esc(l.url)}" rel="noopener">${esc(l.label)}</a></li>`).join("")}</ul>`;
}

/** Footer links only to pages the site has (a site without a sources or about page must not link to one). */
function footer(site: SiteInfo): string {
  const src = site.pages.find((p) => p.slug === "sources"), about = site.pages.find((p) => p.slug === "about");
  const parts = [
    src ? `Facts are summarised from the sources listed on the <a href="${src.file}">${esc(src.nav)}</a> page.` : `© ${esc(site.name)}.`,
    about ? `<a href="${about.file}">About this site</a>.` : "",
  ].filter(Boolean);
  return `<p>${parts.join(" ")}</p>`;
}

function factsBlock(b: NonNullable<PageContent["facts"]>): string {
  return `<section class="facts" aria-labelledby="facts-h">
<h2 id="facts-h">${esc(b.heading ?? "Key facts")}</h2>
<ul class="facts-list">${b.items.map((i) => `<li><span class="fact-value">${esc(i.value)}</span> <span class="fact-label">${esc(i.label)}</span>${i.year ? ` <span class="fact-year">(${esc(i.year)})</span>` : ""}</li>`).join("")}</ul>
</section>`;
}

function cardsBlock(b: NonNullable<PageContent["cards"]>): string {
  return `<section class="cards" aria-labelledby="cards-h">
<h2 id="cards-h">${esc(b.heading ?? "Explore")}</h2>
<ul class="card-list">${b.items.map((i) => `<li class="card"><h3><a href="${esc(i.link)}">${esc(i.title)}</a></h3><p>${esc(i.text)}</p></li>`).join("")}</ul>
</section>`;
}

function gridBlock(b: NonNullable<PageContent["grid"]>, keys: string[]): string {
  const filters = keys.map((k) => {
    const values = [...new Set(b.items.map((i) => String(i[k] ?? "").trim()).filter(Boolean))].sort((x, y) => x.localeCompare(y));
    return `<label>${esc(cap(k))} <select data-filter="${k}"><option value="">All</option>${values.map((v) => `<option value="${valueKey(v)}">${esc(v)}</option>`).join("")}</select></label>`;
  }).join("\n");
  const items = b.items.map((i) => `<li class="grid-item"${keys.map((k) => ` data-${k}="${valueKey(i[k] ?? "")}"`).join("")}><h3>${esc(i.title)}</h3><p>${esc(i.summary)}</p>${keys.length ? `<p class="tags">${keys.map((k) => `${esc(cap(k))}: ${esc(i[k] ?? "")}`).join(" · ")}</p>` : ""}</li>`).join("");
  return `<section class="grid" aria-labelledby="grid-h">
<h2 id="grid-h">${esc(b.heading ?? "Browse")}</h2>
${keys.length ? `<form class="filters" aria-label="Filter the list">\n${filters}\n</form>\n<p class="grid-count" aria-live="polite">${b.items.length} of ${b.items.length} shown</p>` : ""}
<ul class="grid-list">${items}</ul>
</section>`;
}

const isDate = (d: string) => /^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/.test(d);

function timelineBlock(b: NonNullable<PageContent["timeline"]>): string {
  const items = [...b.items].sort((x, y) => x.date.localeCompare(y.date));
  return `<section class="timeline" aria-labelledby="timeline-h">
<h2 id="timeline-h">${esc(b.heading ?? "Timeline")}</h2>
<ol class="timeline-list">${items.map((i) => `<li><time${isDate(i.date) ? ` datetime="${i.date}"` : ""}>${esc(i.date)}</time> ${esc(i.text)}</li>`).join("")}</ol>
</section>`;
}

export const PLACEHOLDER_MARK = '<meta name="generator" content="stitap-placeholder">';

function favicon(site: SiteInfo): string {
  const letter = esc((site.name.trim()[0] ?? "S").toUpperCase());
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><rect width='100' height='100' rx='20' fill='${THEME.accent}'/><text x='50' y='68' font-size='60' text-anchor='middle' fill='#fff' font-family='Georgia,serif'>${letter}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** "Page | Site", unless the page title already names the site (no "Toys | Toys"). */
export function fullTitle(site: SiteInfo, title: string): string {
  return title.toLowerCase().includes(site.name.toLowerCase()) ? title : `${title} | ${site.name}`;
}

export function renderPage(site: SiteInfo, page: PageSpec, c: PageContent, isPlaceholder = false): string {
  const nav = site.pages.map((p) => `<li><a href="${p.file}"${p.slug === page.slug ? ' aria-current="page"' : ""}>${esc(p.nav)}</a></li>`).join("");
  const sections = c.sections.map((s) => [
    `<section>`,
    `<h2>${esc(s.heading)}</h2>`,
    ...(s.paragraphs ?? []).map((p) => `<p>${esc(p)}</p>`),
    s.bullets?.length ? `<ul>${s.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>` : "",
    s.links?.length ? linkList(s.links) : "",
    `</section>`,
  ].filter(Boolean).join("\n")).join("\n");
  const keys = (page.requires?.filterKeys ?? []).map(keyName).filter(Boolean);
  const blocks = [
    c.facts?.items?.length ? factsBlock(c.facts) : "",
    c.cards?.items?.length ? cardsBlock(c.cards) : "",
    c.grid?.items?.length ? gridBlock(c.grid, keys) : "",
  ].filter(Boolean).join("\n");
  const timeline = c.timeline?.items?.length ? timelineBlock(c.timeline) : "";
  const sources = c.sources?.length ? `<section>\n<h2>Sources for this page</h2>\n${linkList(c.sources)}\n</section>` : "";
  const url = site.baseUrl ? `${site.baseUrl.replace(/\/+$/, "")}/${page.file === "index.html" ? "" : page.file}` : "";
  const ld = JSON.stringify({ "@context": "https://schema.org", "@type": "WebPage", name: c.title, description: c.description, ...(url ? { url } : {}), isPartOf: { "@type": "WebSite", name: site.name } }).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(fullTitle(site, c.title))}</title>
<meta name="description" content="${esc(c.description)}">
<meta property="og:title" content="${esc(c.title)}">
<meta property="og:description" content="${esc(c.description)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(site.name)}">
<meta name="twitter:card" content="summary">${url ? `\n<meta property="og:url" content="${esc(url)}">` : ""}
<link rel="icon" href="${favicon(site)}">
<link rel="stylesheet" href="css/style.css">${isPlaceholder ? "\n" + PLACEHOLDER_MARK : ""}
<script type="application/ld+json">${ld}</script>
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header">
<p class="site-name"><a href="index.html">${esc(site.name)}</a></p>
<nav aria-label="Main"><ul>${nav}</ul></nav>
</header>
<main id="main">
<h1>${esc(c.h1)}</h1>
<p class="intro">${esc(c.intro)}</p>
${[blocks, sections, timeline, sources].filter(Boolean).join("\n")}
</main>
<footer class="site-footer">
${footer(site)}
</footer>
<script src="js/main.js" defer></script>${c.grid?.items?.length && keys.length ? '\n<script src="js/filter.js" defer></script>' : ""}
</body>
</html>
`;
}

export const CSS = `:root {
  --ink: ${THEME.ink};
  --paper: ${THEME.paper};
  --accent: ${THEME.accent};
  --muted: ${THEME.muted};
  --focus: ${THEME.focus};
  --line: ${THEME.line};
  --card: ${THEME.card};
}
* { box-sizing: border-box; }
body { margin: 0; font-family: Georgia, "Times New Roman", serif; font-size: 1.05rem; line-height: 1.6; color: var(--ink); background: var(--paper); }
a { color: var(--accent); }
a:focus-visible, select:focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }
.skip-link { position: absolute; left: -999px; top: 0; background: var(--card); padding: 0.5rem 1rem; }
.skip-link:focus { left: 1rem; }
.site-header, .site-footer, main { padding: 1rem; max-width: 64rem; margin: 0 auto; }
.site-name { font-weight: bold; margin: 0 0 0.5rem; }
nav ul { list-style: none; padding: 0; margin: 0; display: flex; flex-wrap: wrap; gap: 0.5rem 1rem; }
nav a[aria-current="page"] { font-weight: bold; text-decoration-thickness: 2px; }
h1 { font-size: 1.8rem; line-height: 1.2; }
h2 { font-size: 1.3rem; margin-top: 2rem; }
h3 { font-size: 1.1rem; margin: 0 0 0.25rem; }
.intro { color: var(--muted); }
.facts-list { list-style: none; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr)); gap: 0.75rem; }
.facts-list li { background: var(--card); border: 1px solid var(--line); border-radius: 6px; padding: 0.75rem; }
.fact-value { display: block; font-size: 1.25rem; font-weight: bold; }
.fact-year { color: var(--muted); }
.card-list, .grid-list { list-style: none; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr)); gap: 1rem; }
.card, .grid-item { background: var(--card); border: 1px solid var(--line); border-radius: 6px; padding: 1rem; }
.card p, .grid-item p { margin: 0.25rem 0 0; }
.tags { color: var(--muted); font-size: 0.9rem; }
.filters { display: flex; flex-wrap: wrap; gap: 0.5rem 1.5rem; margin: 0.5rem 0; }
.filters select { font: inherit; padding: 0.25rem; }
.grid-count { color: var(--muted); }
.timeline-list { padding-left: 1.25rem; border-left: 2px solid var(--line); list-style: none; }
.timeline-list li { margin: 0 0 0.75rem; }
.timeline-list time { font-weight: bold; margin-right: 0.5rem; }
.site-footer { color: var(--muted); font-size: 0.95rem; border-top: 1px solid var(--line); }
[hidden] { display: none !important; }
@media (max-width: 600px) {
  body { font-size: 1rem; }
  h1 { font-size: 1.5rem; }
}
`;

export const JS = `// Progressive enhancement only: the site works without this file.
document.documentElement.classList.add("js");
`;

/** Filters the grid by the selects in .filters (native selects: keyboard and screen-reader friendly). */
export const FILTER_JS = `(function () {
  var form = document.querySelector(".filters");
  if (!form) return;
  var items = Array.prototype.slice.call(document.querySelectorAll(".grid-item"));
  var count = document.querySelector(".grid-count");
  function apply() {
    var selects = Array.prototype.slice.call(form.querySelectorAll("select[data-filter]"));
    var shown = 0;
    items.forEach(function (li) {
      var ok = selects.every(function (s) { return !s.value || li.getAttribute("data-" + s.getAttribute("data-filter")) === s.value; });
      li.hidden = !ok;
      if (ok) shown++;
    });
    if (count) count.textContent = shown + " of " + items.length + " shown";
  }
  form.addEventListener("change", apply);
  apply();
})();
`;

// ---------- HTML structure check ----------

const VOID = new Set(["meta", "link", "br", "img", "input", "hr", "source", "area", "base", "col", "embed", "param", "track", "wbr"]);

/** Problems in a rendered page that browsers forgive but readers and tools do not: unbalanced tags, duplicate ids,
 * images without alt text, heading levels that skip. */
export function htmlProblems(html: string): string[] {
  const out: string[] = [];
  const stack: string[] = [];
  const ids = new Set<string>();
  let lastH = 0;
  const body = html.replace(/<!--[\s\S]*?-->/g, "").replace(/(<script\b[^>]*>)[\s\S]*?(<\/script>)/gi, "$1$2");
  for (const m of body.matchAll(/<(\/?)([a-zA-Z][\w-]*)\b([^>]*)>/g)) {
    const [, close, raw, attrs] = m;
    const tag = raw.toLowerCase();
    if (!close) {
      const id = /\sid="([^"]*)"/.exec(attrs)?.[1];
      if (id) { if (ids.has(id)) out.push(`duplicate id "${id}"`); ids.add(id); }
      if (tag === "img" && !/\salt="/.test(attrs)) out.push("an <img> has no alt text");
      const h = /^h([1-6])$/.exec(tag);
      if (h) { const n = Number(h[1]); if (lastH && n > lastH + 1) out.push(`heading level jumps from h${lastH} to h${n}`); lastH = n; }
      if (!VOID.has(tag) && !attrs.trim().endsWith("/")) stack.push(tag);
    } else {
      const i = stack.lastIndexOf(tag);
      if (i < 0) out.push(`</${tag}> closes nothing`);
      else { if (i !== stack.length - 1) out.push(`<${stack[stack.length - 1]}> is not closed before </${tag}>`); stack.length = i; }
    }
  }
  if (stack.length) out.push(`not closed: ${stack.join(", ")}`);
  return [...new Set(out)];
}

// ---------- build ----------

export interface SiteBuildOptions {
  /** folder with <slug>.json for each page; sources.json holds the sources page's intro and sections */
  contentDir: string;
  outDir: string;
  /** checker to copy into outDir/tests (default: the pack's own check_site.py) */
  checkerPath?: string;
  /** the site's pages; default: contentDir/site.json */
  site?: SiteInfo;
}

export interface PageResult { slug: string; file: string; problems: string[] }
export interface SiteBuildResult {
  ok: boolean; pages: PageResult[]; checkerOutput: string; problems: string[];
  /** names the pages mention that no source covers (listed on the sources page) */
  unsourced: string[];
  /** contrast of the theme's colour pairs (WCAG) and other notes on the build */
  quality: string[];
}

export function placeholder(site: SiteInfo, p: PageSpec): PageContent {
  return {
    title: `${p.nav} (being written)`, description: `This page of ${site.name} is being written; its content is not ready yet.`,
    h1: p.nav, intro: "This page has not been written yet. The other pages of the site are listed in the navigation above.",
    sections: [{ heading: "In progress", paragraphs: ["The content of this page is still being researched and written."] }],
  };
}

const PACK_CHECKER = fileURLToPath(new URL("../../templates/packs/static-content/check_site.py", import.meta.url));

function readJson(path: string): any {
  return JSON.parse(readFileSync(path, "utf8"));
}

/** Shared CSS/JS and the site checker. An existing tests/check_site.py is kept (a project may protect its own). */
export function scaffoldSite(outDir: string, checkerPath?: string): void {
  mkdirSync(join(outDir, "css"), { recursive: true });
  mkdirSync(join(outDir, "js"), { recursive: true });
  mkdirSync(join(outDir, "tests"), { recursive: true });
  mkdirSync(join(outDir, "content"), { recursive: true });
  writeFileSync(join(outDir, "css", "style.css"), CSS);
  writeFileSync(join(outDir, "js", "main.js"), JS);
  writeFileSync(join(outDir, "js", "filter.js"), FILTER_JS);
  if (!existsSync(join(outDir, "tests", "check_site.py"))) copyFileSync(checkerPath ?? PACK_CHECKER, join(outDir, "tests", "check_site.py"));
}

/** robots.txt always; sitemap.xml only with a base URL (a sitemap needs absolute addresses). */
function writeCrawlerFiles(site: SiteInfo, outDir: string): void {
  const base = site.baseUrl?.replace(/\/+$/, "");
  writeFileSync(join(outDir, "robots.txt"), `User-agent: *\nAllow: /\n${base ? `Sitemap: ${base}/sitemap.xml\n` : ""}`);
  if (base) {
    const urls = site.pages.map((p) => `  <url><loc>${esc(`${base}/${p.file === "index.html" ? "" : p.file}`)}</loc></url>`).join("\n");
    writeFileSync(join(outDir, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
  }
}

/** The sources page's generated sections: each page's links (with when they were checked), then the pages the
 * harness's own research read (content/research.json). Shared by the static build and the CMS publish. */
export function sourcesSections(site: SiteInfo, contents: Map<string, PageContent>, contentDir: string): PageContent["sections"] {
      const checked = site.factsChecked ? ` (checked ${site.factsChecked})` : "";
      const linked = site.pages.filter((p) => contents.has(p.slug)).map((p) => {
        const c = contents.get(p.slug)!;
        return { heading: c.title, paragraphs: [], links: (c.sources ?? []).map((l) => ({ label: `${l.label}${checked}`, url: l.url })) };
      }).filter((x) => x.links.length);
      // the pages the harness's own research read and took checked facts from (content/research.json)
      const research: PageContent["sections"] = [];
      const rp = join(contentDir, "research.json");
      if (existsSync(rp)) {
        try {
          const links: { label: string; url: string }[] = [];
          for (const t of Object.values<any>(readJson(rp).topics ?? {})) {
            const urls = new Map<string, string>();
            for (const f of t.findings ?? []) if (/^https:\/\//.test(f.url)) urls.set(f.url, f.title || f.url);
            for (const [url, title] of urls) links.push({ label: `${t.topic}: ${title} (checked ${t.checked})`, url });
          }
          if (links.length) research.push({ heading: "Found by automated research", paragraphs: ["The harness searched the web for these names and kept a fact only when the quoted sentence was on the page."], links });
        } catch { /* a broken research file adds nothing */ }
      }
      return [...linked, ...research];
}

/** Build the site from its content files. A page without valid content is rendered as a marked placeholder; the result says why. */
export function buildSite(o: SiteBuildOptions): SiteBuildResult {
  const site = o.site ?? loadSite(o.contentDir);
  if (!site) throw new Error(`no ${join(o.contentDir, "site.json")}: create the site first (harness site board or site build)`);
  scaffoldSite(o.outDir, o.checkerPath);

  const pages: PageResult[] = [];
  const contents = new Map<string, PageContent>();
  for (const p of site.pages) {
    if (p.slug === "sources") continue;
    const path = join(o.contentDir, `${p.slug}.json`);
    const problems: string[] = [];
    if (!existsSync(path)) problems.push(`no content file ${p.slug}.json`);
    else {
      let c: any;
      try { c = readJson(path); } catch (e: any) { c = undefined; problems.push(`content: not valid JSON (${e.message})`); }
      if (c !== undefined) {
        problems.push(...validate(pageSchemaFor(site, p), c).map((e) => `content: ${e}`));
        if (!problems.length && p.slug !== "about" && !(c.sources?.length)) problems.push("content: no source link on this page");
        if (!problems.length) contents.set(p.slug, c);
      }
    }
    pages.push({ slug: p.slug, file: p.file, problems });
  }

  // every page needs its own title and description (search results and browser tabs tell pages apart by them)
  const seen = { title: new Map<string, string>(), description: new Map<string, string>() };
  for (const pg of pages) {
    const c = contents.get(pg.slug);
    if (!c) continue;
    for (const field of ["title", "description"] as const) {
      const key = c[field].trim().toLowerCase();
      const first = seen[field].get(key);
      if (first) { pg.problems.push(`content: $.${field}: the same ${field} as ${first}; give this page its own ${field}`); contents.delete(pg.slug); }
      else seen[field].set(key, pg.file);
    }
  }

  // sources page: intro and pending list from sources.json, then one section per page with its links and when they were checked
  const srcSpec = site.pages.find((p) => p.slug === "sources");
  const srcPath = join(o.contentDir, "sources.json");
  const srcPage: PageResult = { slug: "sources", file: srcSpec?.file ?? "sources.html", problems: [] };
  if (!srcSpec) { /* this site has no sources page */ }
  else if (!existsSync(srcPath)) srcPage.problems.push("no content file sources.json");
  else {
    const s = readJson(srcPath);
    srcPage.problems.push(...validate(sourcesPageSchema, s).map((e) => `content: ${e}`));
    if (!srcPage.problems.length) {
      contents.set("sources", { ...s, sections: [...s.sections, ...sourcesSections(site, contents, o.contentDir)] });
    }
  }
  if (srcSpec) pages.push(srcPage);

  const render = (pg: PageResult) => {
    const spec = site.pages.find((p) => p.slug === pg.slug)!;
    const c = contents.get(pg.slug);
    const real = !!c && !pg.problems.length;
    writeFileSync(join(o.outDir, pg.file), renderPage(site, spec, real ? c! : placeholder(site, spec), !real));
  };
  // a page without valid content gets a placeholder, so the other pages' navigation links resolve while it is written
  for (const pg of pages) render(pg);
  writeFileSync(join(o.outDir, "404.html"), renderPage(site, { slug: "404", file: "404.html", nav: "Not found" }, {
    title: "Page not found", description: `The page you asked for is not part of ${site.name}. Use the navigation to find what you need.`,
    h1: "Page not found", intro: "The address you followed does not match a page on this site. It may have moved or never existed.",
    sections: [{ heading: "Where to go next", paragraphs: ["Use the navigation above to reach every page of the site, or start again from the home page."] }],
  }));
  writeCrawlerFiles(site, o.outDir);

  // the site checker over every page (the --sources check only when the site has a sources page)
  const written = pages.map((p) => p.file);
  const check = () => {
    const run = spawnSync("python3", ["-I", join(o.outDir, "tests", "check_site.py"), ...written, ...(srcSpec ? ["--sources"] : [])], { cwd: o.outDir, encoding: "utf8" });
    return { status: run.status, output: `${run.stdout ?? ""}${run.stderr ?? ""}`.trim() };
  };
  let run = check();
  // names on the pages that no source covers: the sources page says so plainly (an honest list, no model call), then check again
  const unsourced = [...run.output.matchAll(/^FAIL [\w.-]+: no source listed for (.+?) \(/gm)].map((m) => m[1]);
  const srcContent = contents.get("sources");
  if (srcSpec && srcContent && unsourced.length) {
    contents.set("sources", { ...srcContent, sections: [...srcContent.sections, {
      heading: "Named on this site, no source yet",
      paragraphs: ["These are named on the pages of this site, but no source for them has been found yet. Treat anything the pages say about them as unverified."],
      bullets: unsourced,
    }] });
    render(srcPage);
    run = check();
  }
  const checkerOutput = run.output;
  for (const f of checkerOutput.split("\n").filter((l) => l.startsWith("FAIL "))) {
    const m = /^FAIL ([\w.-]+\.html):? (.*)$/.exec(f);
    const page = m ? pages.find((p) => p.file === m[1]) : undefined;
    if (page) page.problems.push(`check: ${m![2]}`);
  }
  // HTML structure of every rendered page (and the 404 page)
  for (const pg of pages) for (const h of htmlProblems(readFileSync(join(o.outDir, pg.file), "utf8"))) pg.problems.push(`html: ${h}`);
  const notFound = htmlProblems(readFileSync(join(o.outDir, "404.html"), "utf8"));
  const contrastRows = themeContrast();
  const quality = [
    ...contrastRows.map((r) => `contrast ${r.pair}: ${r.ratio}:1 ${r.ok ? "ok" : "TOO LOW"}`),
    ...notFound.map((h) => `404.html: ${h}`),
    site.baseUrl ? `sitemap.xml, og:url and structured-data URLs for ${site.baseUrl} (no <link rel=canonical>: site checkers that forbid outside <link> tags reject it)` : "no base URL: robots.txt written without a sitemap, no page URLs in the social tags (pass --base-url)",
  ];
  const all = [
    ...pages.flatMap((p) => p.problems.map((x) => `${p.file}: ${x}`)),
    ...notFound.map((h) => `404.html: html: ${h}`),
    ...contrastRows.filter((r) => !r.ok).map((r) => `theme: contrast ${r.pair} is ${r.ratio}:1`),
  ];
  return { ok: all.length === 0 && run.status === 0, pages, checkerOutput, problems: all, unsourced, quality };
}

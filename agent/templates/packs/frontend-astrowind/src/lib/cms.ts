/**
 * Content from the headless CMS (stitaP site packs). Every CMS pack stores the same contract:
 * a "pages" collection (slug, file, nav, order, title, description, h1, intro, blocks JSON) and a "site" record
 * (name, description). CMS_KIND picks how to read it: payload (default) or strapi. Read once per build.
 */
export interface Link { label: string; url: string }
export interface Section { heading: string; paragraphs?: string[]; bullets?: string[]; links?: Link[] }
export interface Blocks {
  facts?: { items: { label: string; value: string; year?: string }[] };
  cards?: { items: { title: string; text: string; link: string }[] };
  grid?: { items: Record<string, string>[]; filterKeys?: string[] };
  timeline?: { items: { date: string; text: string }[] };
  sections?: Section[];
  sources?: Link[];
}
export interface CmsPage { slug: string; file: string; nav: string; order: number; title: string; description: string; h1: string; intro: string; blocks: Blocks }
export interface CmsSite { name: string; description: string; footNote?: string }

const env = (k: string) => (typeof process !== 'undefined' ? process.env[k] : undefined) ?? (import.meta.env as Record<string, string | undefined>)[k];
const BASE = (env('CMS_URL') ?? 'http://localhost:3000').replace(/\/+$/, '');
const KIND = env('CMS_KIND') ?? 'payload';
const TOKEN = env('CMS_TOKEN');

async function get(path: string): Promise<any> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (TOKEN) headers.authorization = KIND === 'strapi' ? `Bearer ${TOKEN}` : `users API-Key ${TOKEN}`;
  const res = await fetch(`${BASE}${path}`, { headers });
  if (!res.ok) throw new Error(`CMS ${KIND} at ${BASE}${path} answered ${res.status}: is it running, and is CMS_URL right?`);
  return res.json();
}

const asBlocks = (b: unknown): Blocks => (typeof b === 'string' ? JSON.parse(b) : (b as Blocks) ?? {});
const norm = (d: any): CmsPage => ({
  slug: d.slug, file: d.file, nav: d.nav ?? d.title, order: Number(d.order ?? 0), title: d.title, description: d.description ?? '',
  h1: d.h1 ?? d.title, intro: d.intro ?? '', blocks: asBlocks(d.blocks),
});

let pagesP: Promise<CmsPage[]> | undefined;
export function getPages(): Promise<CmsPage[]> {
  pagesP ??= (async () => {
    const docs = KIND === 'strapi'
      ? (await get('/api/pages?pagination[pageSize]=200&sort=order:asc')).data.map((d: any) => d.attributes ?? d)
      : (await get('/api/pages?limit=200&depth=0&sort=order')).docs;
    return (docs as any[]).map(norm).sort((a, b) => a.order - b.order);
  })();
  return pagesP;
}

let siteP: Promise<CmsSite> | undefined;
export function getSite(): Promise<CmsSite> {
  siteP ??= (async () => {
    const d = KIND === 'strapi' ? ((await get('/api/site')).data ?? {}) : await get('/api/globals/site?depth=0');
    const s = d.attributes ?? d;
    return { name: s.name ?? 'Site', description: s.description ?? '', footNote: s.footNote };
  })();
  return siteP;
}

/** "index.html" → "/", "crafts.html" → "/crafts" (outside links unchanged). */
export function pageHref(file: string): string {
  if (/^[a-z]+:/i.test(file) || file.startsWith('#')) return file;
  const f = file.replace(/\.html?$/, '').replace(/^\/+/, '');
  return f === 'index' || f === '' ? '/' : `/${f}`;
}

/** For theme props that the widgets insert as HTML: the CMS text is text, never markup. */
export function esc(s: unknown): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

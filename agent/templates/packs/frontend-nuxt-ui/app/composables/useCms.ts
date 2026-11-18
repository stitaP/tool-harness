// Content from the headless CMS (stitaP content contract), read on the server while pages are prerendered; the
// browser gets it from the prerendered payload, never from the CMS.
export interface CmsLink { label: string; url: string }
export interface CmsSection { heading: string; paragraphs?: string[]; bullets?: string[]; links?: CmsLink[] }
export interface CmsBlocks {
  facts?: { items: { label: string; value: string; year?: string }[] }
  cards?: { items: { title: string; text: string; link: string }[] }
  grid?: { items: Record<string, string>[]; filterKeys?: string[] }
  timeline?: { items: { date: string; text: string }[] }
  sections?: CmsSection[]
  sources?: CmsLink[]
}
export interface CmsPage { slug: string; file: string; nav: string; order: number; title: string; description: string; h1: string; intro: string; blocks: CmsBlocks }
export interface CmsSite { name: string; description: string; footNote?: string }

export function useCms() {
  const cfg = useRuntimeConfig()
  return useAsyncData('cms', async () => {
    const base = String(cfg.cmsUrl).replace(/\/+$/, '')
    const kind = String(cfg.cmsKind)
    const headers: Record<string, string> = cfg.cmsToken ? { authorization: kind === 'strapi' ? `Bearer ${cfg.cmsToken}` : `users API-Key ${cfg.cmsToken}` } : {}
    const docs: any[] = kind === 'strapi'
      ? (await $fetch<any>(`${base}/api/pages`, { query: { 'pagination[pageSize]': 200, 'sort': 'order:asc' }, headers })).data.map((d: any) => d.attributes ?? d)
      : (await $fetch<any>(`${base}/api/pages`, { query: { limit: 200, depth: 0, sort: 'order' }, headers })).docs
    const s: any = kind === 'strapi' ? ((await $fetch<any>(`${base}/api/site`, { headers })).data ?? {}) : await $fetch<any>(`${base}/api/globals/site`, { query: { depth: 0 }, headers })
    const site = s.attributes ?? s
    const pages: CmsPage[] = docs.map(d => ({
      slug: d.slug, file: d.file, nav: d.nav ?? d.title, order: Number(d.order ?? 0), title: d.title, description: d.description ?? '',
      h1: d.h1 ?? d.title, intro: d.intro ?? '', blocks: typeof d.blocks === 'string' ? JSON.parse(d.blocks) : (d.blocks ?? {})
    })).sort((a, b) => a.order - b.order)
    return { site: { name: site.name ?? 'Site', description: site.description ?? '', footNote: site.footNote } as CmsSite, pages }
  })
}

/** "index.html" → "/", "crafts.html" → "/crafts" (outside links unchanged). */
export function pageHref(file: string): string {
  if (/^[a-z]+:/i.test(file) || file.startsWith('#')) return file
  const f = file.replace(/\.html?$/, '').replace(/^\/+/, '')
  return f === 'index' || f === '' ? '/' : `/${f}`
}

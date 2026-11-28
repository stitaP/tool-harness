// The CMS snapshot (data/cms.json, written by scripts/cms-sync.mjs) and its types (stitaP content contract).
import data from '@/data/cms.json'

export interface Link {
  label: string
  url: string
}
export interface Section {
  heading: string
  paragraphs?: string[]
  bullets?: string[]
  links?: Link[]
}
export interface Blocks {
  facts?: { items: { label: string; value: string; year?: string }[] }
  cards?: { items: { title: string; text: string; link: string }[] }
  grid?: { items: Record<string, string>[]; filterKeys?: string[] }
  timeline?: { items: { date: string; text: string }[] }
  sections?: Section[]
  sources?: Link[]
}
export interface CmsPage {
  slug: string
  file: string
  nav: string
  order: number
  title: string
  description: string
  h1: string
  intro: string
  blocks: Blocks
}

export const site = data.site as { name: string; description: string; footNote?: string }
export const pages = data.pages as CmsPage[]

/** "index.html" → "/", "crafts.html" → "/crafts/" (trailing slash: the export writes crafts/index.html). */
export function pageHref(file: string): string {
  if (/^[a-z]+:/i.test(file) || file.startsWith('#')) return file
  const f = file.replace(/\.html?$/, '').replace(/^\/+/, '')
  return f === 'index' || f === '' ? '/' : `/${f}/`
}
export const slugOf = (p: CmsPage) => pageHref(p.file).replace(/^\/|\/$/g, '')
export const indexPage = () => pages.find((p) => p.slug === 'index' || p.file === 'index.html')

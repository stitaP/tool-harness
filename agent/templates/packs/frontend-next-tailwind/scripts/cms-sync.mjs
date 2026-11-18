// Reads the headless CMS (stitaP content contract) into data/cms.json before `next build`, so every page, the
// navigation and the metadata come from one snapshot. CMS_URL, CMS_KIND (payload | strapi), CMS_TOKEN.
import { writeFileSync } from 'node:fs'

const BASE = (process.env.CMS_URL || 'http://localhost:3000').replace(/\/+$/, '')
const KIND = process.env.CMS_KIND || 'payload'
const TOKEN = process.env.CMS_TOKEN

async function get(path) {
  const headers = { accept: 'application/json' }
  if (TOKEN)
    headers.authorization = KIND === 'strapi' ? `Bearer ${TOKEN}` : `users API-Key ${TOKEN}`
  const res = await fetch(`${BASE}${path}`, { headers })
  if (!res.ok)
    throw new Error(
      `CMS ${KIND} at ${BASE}${path} answered ${res.status}: is it running, and is CMS_URL right?`
    )
  return res.json()
}

const docs =
  KIND === 'strapi'
    ? (await get('/api/pages?pagination[pageSize]=200&sort=order:asc')).data.map(
        (d) => d.attributes ?? d
      )
    : (await get('/api/pages?limit=200&depth=0&sort=order')).docs
const s =
  KIND === 'strapi' ? ((await get('/api/site')).data ?? {}) : await get('/api/globals/site?depth=0')
const site = s.attributes ?? s
const pages = docs
  .map((d) => ({
    slug: d.slug,
    file: d.file,
    nav: d.nav ?? d.title,
    order: Number(d.order ?? 0),
    title: d.title,
    description: d.description ?? '',
    h1: d.h1 ?? d.title,
    intro: d.intro ?? '',
    blocks: typeof d.blocks === 'string' ? JSON.parse(d.blocks) : (d.blocks ?? {}),
  }))
  .sort((a, b) => a.order - b.order)
if (!pages.length) throw new Error(`CMS ${KIND} at ${BASE} has no pages`)
writeFileSync(
  'data/cms.json',
  JSON.stringify(
    {
      site: {
        name: site.name ?? 'Site',
        description: site.description ?? '',
        footNote: site.footNote ?? '',
      },
      pages,
    },
    null,
    2
  ) + '\n'
)
console.log(`cms-sync: ${pages.length} page(s) from ${KIND} at ${BASE}`)

import type { CollectionConfig } from 'payload'

/**
 * Site pages (stitaP content contract): the harness pushes each page the model wrote and checked; every front-end
 * pack reads them over the REST API (/api/pages). "blocks" holds the page's facts, cards, grid, timeline, sections
 * and sources as JSON, the same shape the harness validated.
 */
export const Pages: CollectionConfig = {
  slug: 'pages',
  admin: { useAsTitle: 'title', defaultColumns: ['title', 'slug', 'order', 'updatedAt'] },
  access: { read: () => true },
  defaultSort: 'order',
  fields: [
    { name: 'slug', type: 'text', required: true, unique: true, index: true },
    { name: 'file', type: 'text', required: true, admin: { description: 'File name in the site, e.g. crafts.html' } },
    { name: 'nav', type: 'text', required: true, admin: { description: 'Label in the navigation' } },
    { name: 'order', type: 'number', defaultValue: 0 },
    { name: 'title', type: 'text', required: true },
    { name: 'description', type: 'textarea', required: true },
    { name: 'h1', type: 'text', required: true },
    { name: 'intro', type: 'textarea', required: true },
    { name: 'blocks', type: 'json', admin: { description: 'facts, cards, grid, timeline, sections, sources' } },
  ],
}

import type { GlobalConfig } from 'payload'

/** The site itself (stitaP content contract): name, description and footer note, read by every front-end. */
export const Site: GlobalConfig = {
  slug: 'site',
  access: { read: () => true },
  fields: [
    { name: 'name', type: 'text', required: true },
    { name: 'description', type: 'textarea' },
    { name: 'footNote', type: 'text' },
  ],
}

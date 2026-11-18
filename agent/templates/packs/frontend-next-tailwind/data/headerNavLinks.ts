// Navigation from the CMS snapshot (stitaP site pack): one link per page, in page order.
import { pages, pageHref } from '@/components/cms/cms'

const headerNavLinks = pages
  .filter((p) => p.nav)
  .map((p) => ({ href: pageHref(p.file), title: p.nav }))

export default headerNavLinks

import { MetadataRoute } from 'next'
import siteMetadata from '@/data/siteMetadata'
import { pages, pageHref } from '@/components/cms/cms'

export const dynamic = 'force-static'

export default function sitemap(): MetadataRoute.Sitemap {
  return pages.map((p) => ({
    url: `${siteMetadata.siteUrl}${pageHref(p.file)}`,
    lastModified: new Date().toISOString().split('T')[0],
  }))
}

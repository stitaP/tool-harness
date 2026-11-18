import { genPageMetadata } from 'app/seo'
import CmsPage from '@/components/cms/CmsPage'
import { indexPage } from '@/components/cms/cms'

const page = indexPage()

export const metadata = page
  ? genPageMetadata({ title: page.title, description: page.description })
  : {}

export default function Page() {
  if (!page) throw new Error('the CMS has no index page (slug "index")')
  return <CmsPage page={page} />
}

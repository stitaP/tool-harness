import { notFound } from 'next/navigation'
import { genPageMetadata } from 'app/seo'
import CmsPage from '@/components/cms/CmsPage'
import { pages, slugOf } from '@/components/cms/cms'

export const dynamicParams = false

export function generateStaticParams() {
  return pages.filter((p) => slugOf(p) !== '').map((p) => ({ slug: slugOf(p) }))
}

export async function generateMetadata(props: { params: Promise<{ slug: string }> }) {
  const { slug } = await props.params
  const page = pages.find((p) => slugOf(p) === slug)
  return page ? genPageMetadata({ title: page.title, description: page.description }) : {}
}

export default async function Page(props: { params: Promise<{ slug: string }> }) {
  const { slug } = await props.params
  const page = pages.find((p) => slugOf(p) === slug)
  if (!page) return notFound()
  return <CmsPage page={page} />
}

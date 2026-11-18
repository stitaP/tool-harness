import Link from './Link'
import { pages, pageHref, site } from '@/components/cms/cms'

export default function Footer() {
  return (
    <footer className="mt-20 border-t border-gray-200 py-10 dark:border-gray-800">
      <nav aria-label="Footer" className="flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm">
        {pages.map((p) => (
          <Link
            key={p.slug}
            href={pageHref(p.file)}
            className="hover:text-primary-500 text-gray-600 dark:text-gray-400"
          >
            {p.nav}
          </Link>
        ))}
      </nav>
      <p className="mt-6 text-center text-sm text-gray-500 dark:text-gray-400">
        {site.footNote ||
          `${site.name}. Content gathered from cited sources and checked before publishing.`}
      </p>
    </footer>
  )
}

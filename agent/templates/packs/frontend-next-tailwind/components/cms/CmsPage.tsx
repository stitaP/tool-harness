/**
 * One CMS page in the Tailwind Next.js theme (stitaP site pack): intro hero, facts as stat tiles, cards as linked
 * cards, the filterable grid, a timeline, text sections and sources. React escapes all text from the CMS.
 */
import Link from '@/components/Link'
import FilterGrid from './FilterGrid'
import { pageHref, site, type CmsPage as Page } from './cms'

export default function CmsPage({ page }: { page: Page }) {
  const b = page.blocks ?? {}
  const timeline = [...(b.timeline?.items ?? [])].sort((x, y) => x.date.localeCompare(y.date))
  return (
    <article className="space-y-16 pb-8">
      <header className="from-primary-50 to-primary-100 dark:to-primary-950/40 relative overflow-hidden rounded-3xl bg-gradient-to-br via-white px-6 py-16 text-center sm:px-12 dark:from-gray-900 dark:via-gray-950">
        <p className="text-primary-600 dark:text-primary-400 text-sm font-semibold tracking-widest uppercase">
          {site.name}
        </p>
        <h1 className="mt-4 text-4xl font-extrabold tracking-tight text-gray-900 sm:text-5xl md:text-6xl dark:text-gray-100">
          {page.h1}
        </h1>
        <p className="mx-auto mt-6 max-w-2xl text-lg leading-8 text-gray-600 dark:text-gray-300">
          {page.intro}
        </p>
      </header>

      {b.facts?.items?.length ? (
        <section aria-labelledby="facts">
          <h2 id="facts" className="mb-6 text-2xl font-bold tracking-tight">
            Key facts
          </h2>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {b.facts.items.map((f, i) => (
              <div
                key={i}
                className="rounded-2xl border border-gray-200 p-6 shadow-sm dark:border-gray-800"
              >
                <dt className="text-sm text-gray-500 dark:text-gray-400">
                  {f.label}
                  {f.year ? ` (${f.year})` : ''}
                </dt>
                <dd className="text-primary-600 dark:text-primary-400 mt-2 text-2xl font-bold">
                  {f.value}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      {b.cards?.items?.length ? (
        <section aria-labelledby="explore">
          <h2 id="explore" className="mb-6 text-2xl font-bold tracking-tight">
            Explore
          </h2>
          <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {b.cards.items.map((c, i) => (
              <li key={i}>
                <Link
                  href={pageHref(c.link)}
                  className="group hover:border-primary-400 block h-full rounded-2xl border border-gray-200 p-6 transition hover:-translate-y-0.5 hover:shadow-lg dark:border-gray-800"
                >
                  <h3 className="group-hover:text-primary-600 dark:group-hover:text-primary-400 text-lg font-semibold">
                    {c.title} →
                  </h3>
                  <p className="mt-2 text-gray-600 dark:text-gray-400">{c.text}</p>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {b.grid?.items?.length ? (
        <FilterGrid items={b.grid.items} keys={b.grid.filterKeys ?? []} />
      ) : null}

      {timeline.length ? (
        <section aria-labelledby="timeline">
          <h2 id="timeline" className="mb-6 text-2xl font-bold tracking-tight">
            Timeline
          </h2>
          <ol className="border-primary-200 dark:border-primary-900 relative border-s-2">
            {timeline.map((t, i) => (
              <li key={i} className="ms-6 pb-8 last:pb-0">
                <span
                  className="bg-primary-500 absolute -start-[9px] mt-1.5 h-4 w-4 rounded-full border-2 border-white dark:border-gray-950"
                  aria-hidden="true"
                />
                <time
                  dateTime={t.date}
                  className="text-primary-600 dark:text-primary-400 text-sm font-semibold"
                >
                  {t.date}
                </time>
                <p className="mt-1 text-gray-700 dark:text-gray-300">{t.text}</p>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {(b.sections ?? []).map((s, i) => (
        <section key={i} className="prose prose-lg dark:prose-invert max-w-none">
          <h2>{s.heading}</h2>
          {(s.paragraphs ?? []).map((p, j) => (
            <p key={j}>{p}</p>
          ))}
          {s.bullets?.length ? (
            <ul>
              {s.bullets.map((x, j) => (
                <li key={j}>{x}</li>
              ))}
            </ul>
          ) : null}
          {s.links?.length ? (
            <ul>
              {s.links.map((l, j) => (
                <li key={j}>
                  <Link href={l.url}>{l.label}</Link>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ))}

      {b.sources?.length ? (
        <section aria-labelledby="sources" className="rounded-2xl bg-gray-50 p-6 dark:bg-gray-900">
          <h2 id="sources" className="text-lg font-bold">
            Sources
          </h2>
          <ul className="mt-3 space-y-1 text-sm">
            {b.sources.map((s, i) => (
              <li key={i}>
                <Link
                  href={s.url}
                  className="text-primary-600 dark:text-primary-400 underline underline-offset-2"
                >
                  {s.label}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </article>
  )
}

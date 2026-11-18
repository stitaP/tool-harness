'use client'
/** Filterable card grid (stitaP site pack): one select per filter key; the static export shows every card until a
 * filter is chosen. */
import { useMemo, useState } from 'react'

export default function FilterGrid({
  items,
  keys,
  title = 'All crafts',
}: {
  items: Record<string, string>[]
  keys: string[]
  title?: string
}) {
  const [chosen, setChosen] = useState<Record<string, string>>({})
  const values = useMemo(
    () =>
      Object.fromEntries(
        keys.map((k) => [k, [...new Set(items.map((i) => i[k]).filter(Boolean))].sort()])
      ),
    [items, keys]
  )
  const shown = items.filter((it) => keys.every((k) => !chosen[k] || it[k] === chosen[k]))
  return (
    <section aria-labelledby="grid">
      <h2 id="grid" className="mb-6 text-2xl font-bold tracking-tight">
        {title}
      </h2>
      {keys.length ? (
        <form
          className="mb-6 flex flex-wrap items-end gap-4"
          aria-label="Filter the list"
          onSubmit={(e) => e.preventDefault()}
        >
          {keys.map((k) => (
            <label key={k} className="flex flex-col text-sm font-semibold capitalize">
              {k}
              <select
                className="mt-1 rounded-lg border-gray-300 font-normal dark:border-gray-700 dark:bg-gray-900"
                value={chosen[k] ?? ''}
                onChange={(e) => setChosen({ ...chosen, [k]: e.target.value })}
              >
                <option value="">All</option>
                {values[k].map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <p className="text-sm text-gray-500" aria-live="polite">
            {shown.length} of {items.length} shown
          </p>
        </form>
      ) : null}
      <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((it, i) => (
          <li
            key={`${it.title}-${i}`}
            className="rounded-2xl border border-gray-200 p-6 shadow-sm dark:border-gray-800"
          >
            <h3 className="text-lg font-semibold">{it.title}</h3>
            {keys.length ? (
              <p className="mt-2 flex flex-wrap gap-2 text-xs">
                {keys.map((k) =>
                  it[k] ? (
                    <span
                      key={k}
                      className="bg-primary-100 text-primary-700 dark:bg-primary-900/40 dark:text-primary-300 rounded-full px-2 py-1"
                    >
                      {it[k]}
                    </span>
                  ) : null
                )}
              </p>
            ) : null}
            <p className="mt-3 text-gray-600 dark:text-gray-400">{it.summary}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}

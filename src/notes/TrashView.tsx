import { useMemo } from 'react'
import { trashRoots } from './pageModel'
import { restorePage } from './pagesRepo'
import { usePagesStore } from './pagesStore'
import { pageLabel } from './PageTree'

export function TrashView() {
  const pages = usePagesStore((s) => s.pages)
  const roots = useMemo(() => trashRoots(pages), [pages])

  const restore = (id: string) => {
    const { pages: all, ctx } = usePagesStore.getState()
    restorePage(ctx(), all, id)
  }

  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <h1 className="mb-6 text-2xl font-bold">Trash</h1>
      {roots.length === 0 ? (
        <p className="text-neutral-500">Trash is empty.</p>
      ) : (
        <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
          {roots.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 py-2">
              <span className={`truncate ${p.title ? '' : 'italic text-neutral-500'}`}>{pageLabel(p)}</span>
              <button
                type="button"
                onClick={() => restore(p.id)}
                className="shrink-0 rounded border border-neutral-300 px-2.5 py-1 text-sm hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
              >
                Restore
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

import { useMemo } from 'react'
import { restoreTask } from '../tasks/tasksRepo'
import { restoreGoal } from '../motivation/goalsRepo'
import { restoreHabit } from '../motivation/habitsRepo'
import { useMotivationStore } from '../motivation/motivationStore'
import { restoreQuote } from '../motivation/quotesRepo'
import { useTasksStore } from '../tasks/tasksStore'
import { restoreTemplate } from '../templates/templatesRepo'
import { useTemplatesStore } from '../templates/templatesStore'
import { trashRoots } from './pageModel'
import { restorePage } from './pagesRepo'
import { usePagesStore } from './pagesStore'
import { pageLabel } from './PageTree'

const restoreButton =
  'shrink-0 rounded border border-neutral-300 px-2.5 py-1 text-sm hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'

export function TrashView() {
  const pages = usePagesStore((s) => s.pages)
  const roots = useMemo(() => trashRoots(pages), [pages])
  const tasks = useTasksStore((s) => s.tasks)
  const trashedTasks = useMemo(
    () => tasks.filter((t) => t.deletedAt !== null).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0)),
    [tasks],
  )

  const habits = useMotivationStore((s) => s.habits)
  const goals = useMotivationStore((s) => s.goals)
  const quotes = useMotivationStore((s) => s.quotes)
  const templates = useTemplatesStore((s) => s.templates)
  const trashedMotivation = useMemo(() => {
    const m = useMotivationStore.getState
    const out = [
      ...habits.map((h) => ({ key: `h${h.id}`, label: h.name, kind: 'Habit', deletedAt: h.deletedAt, restore: () => restoreHabit(m().ctx(), h.id) })),
      ...goals.map((g) => ({ key: `g${g.id}`, label: g.name, kind: 'Goal', deletedAt: g.deletedAt, restore: () => restoreGoal(m().ctx(), g.id) })),
      ...quotes.map((q) => ({ key: `q${q.id}`, label: q.text, kind: 'Quote', deletedAt: q.deletedAt ?? null, restore: () => restoreQuote(m().ctx(), q.id!) })),
    ]
    out.push(...templates.map((t) => ({ key: `t${t.id}`, label: t.name, kind: 'Template', deletedAt: t.deletedAt ?? null, restore: () => restoreTemplate(useTemplatesStore.getState().ctx(), t.id!) })))
    return out.filter((x) => x.deletedAt !== null).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
  }, [habits, goals, quotes, templates])

  const restore = (id: string) => {
    const { pages: all, ctx } = usePagesStore.getState()
    restorePage(ctx(), all, id)
  }

  const restoreT = (id: string) => restoreTask(useTasksStore.getState().ctx(), id)

  const empty = roots.length === 0 && trashedTasks.length === 0 && trashedMotivation.length === 0

  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <h1 className="mb-2 text-2xl font-bold">Trash</h1>
      <p className="mb-6 text-sm text-neutral-500">Items stay in Trash until you restore them. Automatic clean-up after 30 days comes in a later update.</p>
      {empty ? (
        <p className="text-neutral-500">Trash is empty.</p>
      ) : (
        <div className="space-y-8">
          {roots.length > 0 && (
            <section aria-labelledby="trash-notes">
              <h2 id="trash-notes" className="mb-2 text-sm font-semibold text-neutral-500">Notes</h2>
              <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {roots.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                    <span className={`truncate ${p.title ? '' : 'italic text-neutral-500'}`}>{pageLabel(p)}</span>
                    <button type="button" onClick={() => restore(p.id)} className={restoreButton}>Restore</button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {trashedTasks.length > 0 && (
            <section aria-labelledby="trash-tasks">
              <h2 id="trash-tasks" className="mb-2 text-sm font-semibold text-neutral-500">Tasks</h2>
              <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {trashedTasks.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0 truncate">
                      <span className={t.title ? '' : 'italic text-neutral-500'}>{t.title || 'Untitled'}</span>
                      <span className="ml-2 text-xs text-neutral-500">Deleted {new Date(t.deletedAt!).toLocaleDateString()}</span>
                    </span>
                    <button type="button" onClick={() => restoreT(t.id)} className={restoreButton}>Restore</button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {trashedMotivation.length > 0 && (
            <section aria-labelledby="trash-motivation">
              <h2 id="trash-motivation" className="mb-2 text-sm font-semibold text-neutral-500">Habits, goals, quotes and templates</h2>
              <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {trashedMotivation.map((x) => (
                  <li key={x.key} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0 truncate">
                      <span>{x.label}</span>
                      <span className="ml-2 text-xs text-neutral-500">{x.kind}, deleted {new Date(x.deletedAt!).toLocaleDateString()}</span>
                    </span>
                    <button type="button" onClick={x.restore} className={restoreButton}>Restore</button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  )
}

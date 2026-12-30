import { useMemo, useState } from 'react'
import { restoreEvents } from '../calendar/eventsRepo'
import { useEventsStore } from '../calendar/eventsStore'
import { restoreTask } from '../tasks/tasksRepo'
import { restoreGoal } from '../motivation/goalsRepo'
import { restoreHabit } from '../motivation/habitsRepo'
import { useMotivationStore } from '../motivation/motivationStore'
import { restoreQuote } from '../motivation/quotesRepo'
import { useTasksStore } from '../tasks/tasksStore'
import { restoreTemplate } from '../templates/templatesRepo'
import { useTemplatesStore } from '../templates/templatesStore'
import { descendantIds, trashRoots, type Page } from './pageModel'
import { restorePage } from './pagesRepo'
import { usePagesStore } from './pagesStore'
import { pageLabel } from './PageTree'
import { isLocalMode } from '../firebase/mode'
import { isOnline } from '../sync/index'
import { deleteForever, type TrashKind } from '../trash/purgeRepo'

const restoreButton =
  'shrink-0 rounded border border-neutral-300 px-2.5 py-1 text-sm hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'

/** Inline confirm, then fire and forget: the store listeners remove the item once the delete lands. With an account it is network-only, so not offered offline. */
function DeleteForever({ onConfirm }: { onConfirm: () => Promise<void> }) {
  const [state, setState] = useState<'idle' | 'asking' | 'offline' | 'failed'>('idle')
  const open = () => setState(isOnline() || isLocalMode() ? 'asking' : 'offline')
  const confirm = () => {
    setState('idle')
    onConfirm().catch((e) => {
      console.error('delete forever failed', e)
      setState('failed')
    })
  }
  if (state === 'offline') {
    return (
      <span role="status" className="flex shrink-0 items-center gap-2 text-sm text-neutral-500">
        Connect to the internet to delete forever.
        <button type="button" onClick={() => setState('idle')} className={restoreButton}>OK</button>
      </span>
    )
  }
  if (state === 'asking') {
    return (
      <span className="flex shrink-0 items-center gap-2 text-sm">
        <span>Delete forever? This cannot be undone.</span>
        <button type="button" onClick={confirm} className={`${restoreButton} text-red-600`}>Delete</button>
        <button type="button" onClick={() => setState('idle')} className={restoreButton}>Cancel</button>
      </span>
    )
  }
  return (
    <>
      {state === 'failed' && <span role="alert" className="text-sm text-red-600">Could not delete. Try again.</span>}
      <button type="button" onClick={open} className={`${restoreButton} text-red-600`}>Delete forever</button>
    </>
  )
}

/** "with 2 subpages": the trashed children that went along with a trashed note. */
function SubpageCount({ pages, id }: { pages: Page[]; id: string }) {
  const gone = new Set(pages.filter((p) => p.deletedAt !== null).map((p) => p.id))
  const n = descendantIds(pages, id).filter((x) => gone.has(x)).length
  if (n === 0) return null
  return <span className="ml-2 text-xs text-neutral-500">with {n} subpage{n === 1 ? '' : 's'}</span>
}

export function TrashView() {
  const pages = usePagesStore((s) => s.pages)
  const roots = useMemo(() => trashRoots(pages), [pages])
  const tasks = useTasksStore((s) => s.tasks)
  const trashedTasks = useMemo(
    () => tasks.filter((t) => t.deletedAt !== null && !t.undoTrashed).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0)),
    [tasks],
  )

  const events = useEventsStore((s) => s.events)
  // A series deleted as a whole took its changed days along: one row for all of them.
  const trashedEvents = useMemo(() => {
    const gone = events.filter((e) => e.deletedAt !== null && !e.undoTrashed)
    const byId = new Map(gone.map((e) => [e.id, e]))
    const withSeries = (e: (typeof gone)[number]) => e.seriesId !== null && byId.get(e.seriesId)?.deletedAt === e.deletedAt
    return gone.filter((e) => !withSeries(e)).sort((a, b) => b.deletedAt! - a.deletedAt!)
      .map((e) => ({ event: e, ids: [e.id, ...gone.filter((x) => x.seriesId === e.id && withSeries(x)).map((x) => x.id)] }))
  }, [events])

  const habits = useMotivationStore((s) => s.habits)
  const goals = useMotivationStore((s) => s.goals)
  const quotes = useMotivationStore((s) => s.quotes)
  const templates = useTemplatesStore((s) => s.templates)
  const trashedMotivation = useMemo(() => {
    const m = useMotivationStore.getState
    const out = [
      ...habits.map((h) => ({ key: `h${h.id}`, label: h.name, kind: 'Habit', deletedAt: h.deletedAt, forever: () => deleteForever(m().ctx(), 'habits', h.id), restore: () => restoreHabit(m().ctx(), h.id) })),
      ...goals.map((g) => ({ key: `g${g.id}`, label: g.name, kind: 'Goal', deletedAt: g.deletedAt, forever: () => deleteForever(m().ctx(), 'goals', g.id), restore: () => restoreGoal(m().ctx(), g.id) })),
      ...quotes.map((q) => ({ key: `q${q.id}`, label: q.text, kind: 'Quote', deletedAt: q.deletedAt ?? null, forever: () => deleteForever(m().ctx(), 'quotes', q.id!), restore: () => restoreQuote(m().ctx(), q.id!) })),
    ]
    out.push(...templates.map((t) => ({ key: `t${t.id}`, label: t.name, kind: 'Template', deletedAt: t.deletedAt ?? null, forever: () => deleteForever(useTemplatesStore.getState().ctx(), 'templates', t.id!), restore: () => restoreTemplate(useTemplatesStore.getState().ctx(), t.id!) })))
    return out.filter((x) => x.deletedAt !== null).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
  }, [habits, goals, quotes, templates])

  const restore = (id: string) => {
    const { pages: all, ctx } = usePagesStore.getState()
    restorePage(ctx(), all, id)
  }

  const forever = (kind: TrashKind, id: string) => deleteForever(usePagesStore.getState().ctx(), kind, id)

  const restoreT = (id: string) => restoreTask(useTasksStore.getState().ctx(), id)

  const empty = roots.length === 0 && trashedTasks.length === 0 && trashedEvents.length === 0 && trashedMotivation.length === 0

  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <h1 className="mb-2 text-2xl font-bold">Trash</h1>
      <p className="mb-6 text-sm text-neutral-500">Items in Trash are deleted forever after 30 days.</p>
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
                    <span className="min-w-0 truncate">
                      <span className={p.title ? '' : 'italic text-neutral-500'}>{pageLabel(p)}</span>
                      <SubpageCount pages={pages} id={p.id} />
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <button type="button" onClick={() => restore(p.id)} className={restoreButton}>Restore</button>
                      <DeleteForever onConfirm={() => forever('pages', p.id)} />
                    </span>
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
                    <span className="flex shrink-0 items-center gap-2">
                      <button type="button" onClick={() => restoreT(t.id)} className={restoreButton}>Restore</button>
                      <DeleteForever onConfirm={() => deleteForever(useTasksStore.getState().ctx(), 'tasks', t.id)} />
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {trashedEvents.length > 0 && (
            <section aria-labelledby="trash-events">
              <h2 id="trash-events" className="mb-2 text-sm font-semibold text-neutral-500">Events</h2>
              <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {trashedEvents.map(({ event: e, ids }) => (
                  <li key={e.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0 truncate">
                      <span className={e.title ? '' : 'italic text-neutral-500'}>{e.title || '(No title)'}</span>
                      <span className="ml-2 text-xs text-neutral-500">{e.rrule ? 'Repeating, deleted' : 'Deleted'} {new Date(e.deletedAt!).toLocaleDateString()}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <button type="button" onClick={() => restoreEvents(useEventsStore.getState().ctx(), ids)} className={restoreButton}>Restore</button>
                      <DeleteForever onConfirm={async () => { for (const id of ids) await deleteForever(useEventsStore.getState().ctx(), 'events', id) }} />
                    </span>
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
                    <span className="flex shrink-0 items-center gap-2">
                      <button type="button" onClick={x.restore} className={restoreButton}>Restore</button>
                      <DeleteForever onConfirm={x.forever} />
                    </span>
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

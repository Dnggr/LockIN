import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { isOnline } from '../sync/index'
import { tabKeys } from '../ui/tabKeys'
import { replaceState, TaskEditor, useCanGoBack } from './TaskEditor'
import { GhostRow, useDoneGhosts, withGhosts } from './DoneGhost'
import { TaskRow } from './TaskRow'
import { createTask } from './tasksRepo'
import { futureReminder, QUICK_ESTIMATE_MIN, quickLabel, quickParse } from './quickParse'
import { useTasksStore } from './tasksStore'
import { bucket, type Task } from './taskModel'
import { useToday } from './useToday'

const TABS = [
  { id: 'today', label: 'Today', key: 'today' },
  { id: 'upcoming', label: 'Upcoming', key: 'upcoming' },
  { id: 'nodate', label: 'No date', key: 'noDate' },
  { id: 'done', label: 'Done', key: 'done' },
] as const
export type TabId = (typeof TABS)[number]['id']

export function tabFrom(value: string | null): TabId {
  return TABS.find((t) => t.id === value)?.id ?? 'today'
}

export function TasksView() {
  const { id } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const addRef = useRef<HTMLInputElement>(null)
  // The palette's New task: focus the box, then drop the flag so a reload or Back does not repeat it.
  const focusAdd = (location.state as { focusAdd?: boolean } | null)?.focusAdd === true
  useEffect(() => {
    if (!focusAdd) return
    addRef.current?.focus()
    navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null })
  }, [focusAdd, navigate, location.pathname, location.search])
  const [search, setSearch] = useSearchParams()
  const tab = tabFrom(search.get('tab'))
  const today = useToday()
  const tasks = useTasksStore((s) => s.tasks)
  const serverSynced = useTasksStore((s) => s.serverSynced)
  const buckets = useMemo(() => bucket(tasks, today), [tasks, today])
  const [draft, setDraft] = useState('')
  // Counts quick adds; non-zero shows the note. Each add restarts the 3 s timer.
  const [added, setAdded] = useState<{ n: number; tab: TabId } | null>(null)
  // The detected date the user dismissed with x; it stays dismissed until a different date is read.
  const [ignored, setIgnored] = useState<string | null>(null)
  const parsed = useMemo(() => quickParse(draft, new Date()), [draft])
  const parsedKey = parsed.date === null ? null : `${parsed.matched}|${parsed.date}|${parsed.time}`
  const detected = parsedKey !== null && parsedKey !== ignored ? parsed : null
  // A time already past today gets no reminder, so the chip does not promise one.
  const reminderAt = detected?.date && detected.time ? futureReminder(detected.date, detected.time, Date.now()) : null
  const shown = detected && reminderAt === null && detected.time ? { ...detected, time: null } : detected

  useEffect(() => {
    if (added === null) return
    const t = setTimeout(() => setAdded(null), 3000)
    return () => clearTimeout(t)
  }, [added])

  const canGoBack = useCanGoBack()
  // With the editor open, switching tab or task replaces the entry, so Close (back) still leaves the editor.
  const inPlace = id ? replaceState(canGoBack) : undefined

  const current = TABS.find((t) => t.id === tab)!
  const list = buckets[current.key]
  const { ghosts, drop } = useDoneGhosts(list)
  const rows = withGhosts(list, ghosts)
  // An empty cache is not proof of no tasks until the server has answered (or we are offline with a cache).
  const final = serverSynced || (tasks.length > 0 && !isOnline())

  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])
  // Keyboard moves replace the entry (arrowing through tabs must not stack history); clicks push as before.
  const selectTab = (tabId: TabId, keyboard = false) =>
    setSearch({ tab: tabId }, keyboard ? { replace: true, state: replaceState(canGoBack) } : { replace: inPlace !== undefined, state: inPlace })
  const onTabKey = (e: React.KeyboardEvent<HTMLButtonElement>, i: number) => {
    if (e.target !== e.currentTarget) return
    const next = tabKeys(e, i, TABS.length)
    if (next === null) return
    e.preventDefault()
    selectTab(TABS[next].id, true)
    tabRefs.current[next]?.focus()
  }

  const quickAdd = () => {
    const typed = draft.trim()
    if (!typed) return
    const ctx = useTasksStore.getState().ctx()
    let landed: TabId = 'nodate'
    if (detected?.date) {
      // Dated tasks need an estimate (P7-1). A time sets a reminder only if that moment is still ahead.
      createTask(ctx, {
        title: detected.title,
        targetDate: detected.date,
        estimateMin: QUICK_ESTIMATE_MIN,
        ...(reminderAt !== null ? { reminderAt } : {}),
      })
      landed = detected.date <= today ? 'today' : 'upcoming'
    } else {
      createTask(ctx, { title: typed })
    }
    setDraft('')
    setIgnored(null)
    setAdded((a) => ({ n: (a?.n ?? 0) + 1, tab: landed }))
  }

  return (
    <div className="flex h-full">
      <section className={`min-w-0 flex-1 overflow-y-auto ${id ? 'hidden md:block' : ''}`}>
        <div className="mx-auto max-w-3xl px-6 py-8">
          <h1 className="mb-4 text-2xl font-bold">Tasks</h1>
          <input
            ref={addRef}
            aria-label="Add a task"
            placeholder="Add a task"
            value={draft}
            onChange={(e) => { setDraft(e.target.value); if (e.target.value === '') setIgnored(null) }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault()
                quickAdd()
              }
            }}
            className="block w-full rounded border border-neutral-300 bg-white px-3 py-2 dark:border-neutral-700 dark:bg-neutral-900"
          />
          <div aria-live="polite">
            {shown?.date && (
              <span
                aria-label="Detected date"
                role="group"
                className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-blue-300 bg-blue-50 py-0 pl-2.5 pr-0.5 text-sm text-blue-900 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-200"
              >
                {quickLabel(shown, today)}
                <button
                  type="button"
                  aria-label="Ignore date"
                  onClick={() => setIgnored(parsedKey)}
                  className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-blue-200 dark:hover:bg-blue-900"
                >
                  ×
                </button>
              </span>
            )}
          </div>
          <p aria-live="polite" className="mt-1 h-5 text-sm text-neutral-500">
            {added !== null && added.tab !== tab ? <span className="fx-toast">Added to {TABS.find((t) => t.id === added.tab)!.label}</span> : ''}
          </p>
          <div role="tablist" aria-label="Task lists" className="no-scrollbar mt-2 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-neutral-200 dark:border-neutral-800">
            {TABS.map((t, i) => (
              <button
                key={t.id}
                ref={(el) => { tabRefs.current[i] = el }}
                tabIndex={t.id === tab ? 0 : -1}
                onKeyDown={(e) => onTabKey(e, i)}
                type="button"
                role="tab"
                id={`tasks-tab-${t.id}`}
                aria-selected={t.id === tab}
                aria-controls="tasks-panel"
                onClick={() => selectTab(t.id)}
                className={`whitespace-nowrap border-b-2 px-3 py-1.5 text-sm ${
                  t.id === tab ? 'border-blue-600 font-medium' : 'border-transparent text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200'
                }`}
              >
                {t.label} <span className="text-xs text-neutral-500">{buckets[t.key].length}</span>
              </button>
            ))}
          </div>
          <div role="tabpanel" id="tasks-panel" aria-labelledby={`tasks-tab-${tab}`}>
            {rows.length === 0 ? (
              final ? <p className="py-6 text-neutral-500">No tasks</p> : null
            ) : (
              <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {rows.map((r) => 'ghost' in r && r.ghost
                  ? <GhostRow key={`g-${r.task.id}`} task={r.task} onDone={() => drop(r.task.id)} />
                  : <TaskRow key={r.id} task={r as Task} today={today} href={`/tasks/${r.id}?tab=${tab}`} replaceState={inPlace} />)}
              </ul>
            )}
          </div>
        </div>
      </section>
      {id && <TaskEditor key={id} taskId={id} tab={tab} today={today} newDeadline={search.get('deadline')} newTitle={search.get('title')} />}
    </div>
  )
}

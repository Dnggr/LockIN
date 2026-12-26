import { useEffect, useMemo, useRef } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { isOnline } from '../sync/index'
import { tabKeys } from '../ui/tabKeys'
import { replaceState, TaskEditor, useCanGoBack } from './TaskEditor'
import { AddTask } from './AddTask'
import { TaskList } from './TaskList'
import { useTasksStore } from './tasksStore'
import { bucket } from './taskModel'
import { useToday } from './useToday'

const TABS = [
  { id: 'today', label: 'Today', key: 'today' },
  { id: 'upcoming', label: 'Upcoming', key: 'upcoming' },
  { id: 'nodate', label: 'No date', key: 'noDate' },
  { id: 'done', label: 'Done', key: 'done' },
] as const
const EMPTY: Record<string, string> = {
  today: 'No tasks for today.',
  upcoming: 'No tasks ahead. Add one with a day, like: Pay rent friday',
  nodate: 'No tasks without a date.',
  done: 'No finished tasks yet.',
}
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
  const loaded = useTasksStore((s) => s.loaded)
  const buckets = useMemo(() => bucket(tasks, today), [tasks, today])
  const canGoBack = useCanGoBack()
  // With the editor open, switching tab or task replaces the entry, so Close (back) still leaves the editor.
  const inPlace = id ? replaceState(canGoBack) : undefined

  const current = TABS.find((t) => t.id === tab)!
  const list = buckets[current.key]
  // An empty cache is not proof of no tasks until the server has answered, or the device is offline with its cache loaded.
  const final = loaded && (serverSynced || !isOnline())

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

  return (
    <div className="flex h-full">
      <section className={`min-w-0 flex-1 overflow-y-auto ${id ? 'hidden md:block' : ''}`}>
        <div className="mx-auto max-w-3xl px-6 py-8">
          <h1 className="mb-4 text-2xl font-bold">Tasks</h1>
          <AddTask inputRef={addRef} today={today} here={tab} />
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
                className={`whitespace-nowrap border-b-2 px-2 py-1.5 text-sm sm:px-3 ${
                  t.id === tab ? 'border-blue-600 font-medium' : 'border-transparent text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200'
                }`}
              >
                {t.label} <span className="text-xs text-neutral-500">{buckets[t.key].length}</span>
              </button>
            ))}
          </div>
          <div role="tabpanel" id="tasks-panel" aria-labelledby={`tasks-tab-${tab}`}>
            {list.length === 0 && final && <p className="py-6 text-neutral-500">{EMPTY[tab]}</p>}
            {/* Mounted when empty too: the last row still fades out. */}
            <TaskList tasks={list} today={today} tab={tab} grouped={tab === 'today' || tab === 'upcoming'} level="h2" replaceState={inPlace} />
          </div>
        </div>
      </section>
      {id && <TaskEditor key={id} taskId={id} tab={tab} today={today} newDeadline={search.get('deadline')} newTitle={search.get('title')} />}
    </div>
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { usePagesStore } from './pagesStore'
import { useTasksStore } from '../tasks/tasksStore'
import { searchPages, searchTasks, type SearchHit, type TaskHit } from './searchModel'
import { useNewRootPage } from './PageTree'
import { filterActions, type PaletteAction } from '../ui/paletteActions'
import { Keys } from '../ui/Keys'
import { shortcutFor } from '../ui/shortcuts'

type Item =
  | { kind: 'action'; id: string; action: PaletteAction }
  | { kind: 'note'; id: string; hit: SearchHit }
  | { kind: 'task'; id: string; task: TaskHit }

const MAX_TASK_HITS = 5

export function SearchDialog({ open, onClose, onShowShortcuts }: { open: boolean; onClose(): void; onShowShortcuts?(returnTo: Element | null): void }) {
  const pages = usePagesStore((s) => s.pages)
  const ready = usePagesStore((s) => s.loaded && s.serverSynced)
  const navigate = useNavigate()
  const newNote = useNewRootPage()
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<number | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const returnTo = useRef<Element | null>(null)

  useEffect(() => {
    if (!open) return
    returnTo.current = document.activeElement
    setQuery('')
    setSelected(null)
    inputRef.current?.focus()
    return () => {
      const el = returnTo.current
      if (el instanceof HTMLElement && el.isConnected) el.focus()
    }
  }, [open])

  const noteHits: SearchHit[] = useMemo(() => (open && query.trim() ? searchPages(pages, query) : []), [open, pages, query])
  const actions = useMemo(() => (open ? filterActions(query) : []), [open, query])
  const tasks = useTasksStore((s) => s.tasks)
  const taskHits = useMemo(() => (open ? searchTasks(tasks, query, MAX_TASK_HITS) : []), [open, tasks, query])
  const items: Item[] = useMemo(
    () => [
      ...actions.map((a): Item => ({ kind: 'action', id: `action-${a.id}`, action: a })),
      ...noteHits.map((h): Item => ({ kind: 'note', id: h.id, hit: h })),
      ...taskHits.map((t): Item => ({ kind: 'task', id: `task-${t.id}`, task: t })),
    ],
    [actions, noteHits, taskHits],
  )

  const groups = (['action', 'note', 'task'] as const)
    .map((kind) => ({ kind, items: items.map((item, i) => ({ item, i })).filter((x) => x.item.kind === kind) }))
    .filter((g) => g.items.length > 0)

  // Enter opens the searched note rather than a side-effect action: when notes match and no action
  // label starts with the query, the first note is selected (the visual order is unchanged).
  const q = query.trim().toLowerCase()
  const firstNote = items.findIndex((i) => i.kind === 'note')
  const defaultIndex = firstNote > 0 && !actions.some((a) => a.label.toLowerCase().startsWith(q)) ? firstNote : 0
  const active = Math.min(selected ?? defaultIndex, Math.max(items.length - 1, 0))
  const activeId = items[active] ? `search-opt-${items[active].id}` : undefined
  useEffect(() => {
    if (!activeId) return
    const el = document.getElementById(activeId)
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' })
  }, [activeId])

  if (!open) return null

  const choose = (item: Item | undefined) => {
    if (!item) return
    // Moving somewhere (a note, a page, the Add a task box): the destination takes focus.
    // Actions that stay put (water, theme) leave returnTo alone, so focus goes back to the opener.
    const leave = () => { returnTo.current = null }
    if (item.kind === 'note') {
      leave()
      onClose()
      return void navigate(`/page/${item.hit.id}`)
    }
    if (item.kind === 'task') {
      leave()
      onClose()
      return void navigate(`/tasks/${item.task.id}`)
    }
    onClose()
    item.action.run({
      navigate: (path, state) => { leave(); navigate(path, state === undefined ? undefined : { state }) },
      newNote: () => { leave(); newNote() },
      showShortcuts: () => {
        // The sheet gives focus back to the original opener when it closes.
        const from = returnTo.current
        leave()
        onShowShortcuts?.(from)
      },
    })
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSelected(Math.min(active + 1, items.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSelected(Math.max(active - 1, 0))
    } else if (e.key === 'Enter') {
      if (e.nativeEvent.isComposing) return
      e.preventDefault()
      choose(items[active])
    }
  }

  return (
    <div
      className="fx-backdrop fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-[12vh]"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search"
        onKeyDown={onKeyDown}
        className="fx-dialog w-full max-w-lg overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-xl dark:border-neutral-700 dark:bg-neutral-900"
      >
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => { setQuery(e.target.value); setSelected(null) }}
          placeholder="Search notes or type a command"
          aria-label="Search notes or type a command"
          role="combobox"
          aria-expanded={items.length > 0}
          aria-controls={items.length > 0 ? 'search-results' : undefined}
          aria-activedescendant={activeId}
          className="w-full border-b border-neutral-200 bg-transparent px-4 py-3 text-base outline-none dark:border-neutral-700"
        />
        {items.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-neutral-500">{ready ? 'No matches' : 'Loading notes…'}</p>
        ) : (
          <div id="search-results" role="listbox" aria-label="Results" className="max-h-[60vh] overflow-y-auto p-1">
            {groups.map((g) => (
              <div key={g.kind} role="group" aria-labelledby={`search-group-${g.kind}`}>
                <div id={`search-group-${g.kind}`} className="px-3 pb-1 pt-2 text-xs font-medium uppercase tracking-wide text-neutral-500">
                  {g.kind === 'action' ? 'Actions' : g.kind === 'note' ? 'Notes' : 'Tasks'}
                </div>
                {g.items.map(({ item, i }) => (
                  <div
                    key={item.id}
                    id={`search-opt-${item.id}`}
                    role="option"
                    aria-selected={i === active}
                    onMouseMove={() => setSelected(i)}
                    onClick={() => choose(item)}
                    className={`flex cursor-pointer items-center justify-between gap-3 rounded px-3 py-2 ${i === active ? 'bg-neutral-200 dark:bg-neutral-800' : ''}`}
                  >
                    {item.kind === 'task' ? (
                      <>
                        <div className="min-w-0">
                          <div className="truncate text-sm">{item.task.title || 'Untitled'}</div>
                          {item.task.snippet && <div className="truncate text-xs text-neutral-500">{item.task.snippet}</div>}
                        </div>
                        {item.task.done && <span className="shrink-0 text-xs text-neutral-500">Done</span>}
                      </>
                    ) : item.kind === 'action' ? (
                      <>
                        <span className="truncate text-sm">{item.action.label}</span>
                        <Keys keys={shortcutFor(item.action.label)} />
                      </>
                    ) : (
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{item.hit.title || 'Untitled'}</div>
                        {item.hit.snippet && <div className="truncate text-xs text-neutral-500">{item.hit.snippet}</div>}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

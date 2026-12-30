import type { CSSProperties } from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Task } from './taskModel'

/** Ids ticked a moment ago, so a list can tell "just completed" from "removed some other way". */
const justDone = new Map<string, { at: number; height: number }>()
const RECENT_MS = 400

/** The row's height is read now, while the row is still on screen, so its ghost starts the same size. */
export function markJustDone(id: string): void {
  const row = document.querySelector(`li[data-task-id="${CSS.escape(id)}"]`)
  justDone.set(id, { at: Date.now(), height: row?.getBoundingClientRect().height ?? 0 })
}

/** Undo: the task is back, so it must not also leave a ghost. */
export function unmarkJustDone(id: string): void {
  justDone.delete(id)
}

const recent = (id: string) => Date.now() - (justDone.get(id)?.at ?? 0) < RECENT_MS

interface Ghost { task: Task; index: number; height: number }

/**
 * Visual only. When a task just ticked leaves `list`, keeps a ghost of its row in the same spot
 * for the pop and fade-out (`data-motion="on"` only). The real task is already in Done.
 */
export function useDoneGhosts(list: Task[], scope = ''): { ghosts: Ghost[]; drop(id: string): void } {
  const prev = useRef(list)
  const prevScope = useRef(scope)
  const [ghosts, setGhosts] = useState<Ghost[]>([])
  useLayoutEffect(() => {
    const before = prev.current
    prev.current = list
    // A ghost belongs to the list it was ticked in: another tab shows no ghosts and leaves none behind.
    if (prevScope.current !== scope) {
      prevScope.current = scope
      setGhosts((g) => (g.length > 0 ? [] : g))
      return
    }
    if (document.documentElement.dataset.motion !== 'on') return
    const ids = new Set(list.map((t) => t.id))
    const added = before
      .map((task, index) => ({ task, index, height: justDone.get(task.id)?.height ?? 0 }))
      .filter(({ task }) => !ids.has(task.id) && recent(task.id))
    if (added.length > 0) setGhosts((g) => [...g, ...added])
  }, [list, scope])
  return { ghosts, drop: (id) => setGhosts((g) => g.filter((x) => x.task.id !== id)) }
}

/** The rows to draw: the list with each ghost put back at the index its task left from. */
export function withGhosts(list: Task[], ghosts: Ghost[]): ((Task & { ghost?: false }) | { ghost: true; task: Task; height: number })[] {
  const rows: ((Task & { ghost?: false }) | { ghost: true; task: Task; height: number })[] = [...list]
  const live = new Set(list.map((t) => t.id))
  for (const g of [...ghosts].filter((x) => !live.has(x.task.id)).sort((a, b) => a.index - b.index)) rows.splice(Math.min(g.index, rows.length), 0, { ghost: true, task: g.task, height: g.height })
  return rows
}

export function GhostRow({ task, height, onDone }: { task: Task; height: number; onDone(): void }) {
  // The animation is 300 ms; the timer is the backstop if animationend never fires.
  const done = useRef(onDone)
  done.current = onDone
  useEffect(() => {
    const t = setTimeout(() => done.current(), 350)
    return () => clearTimeout(t)
  }, [])
  return (
    <li
      aria-hidden="true"
      data-ghost
      style={height > 0 ? ({ '--ghost-h': `${height}px` } as CSSProperties) : undefined}
      className="fx-ghost pointer-events-none flex items-center gap-3 overflow-hidden py-2"
    >
      <svg viewBox="0 0 16 16" fill="none" className="fx-ghost-box size-4 shrink-0">
        <rect x="1" y="1" width="14" height="14" rx="2.5" className="fill-blue-600" />
        <path d="M4.2 8.4 7 11.1l4.9-6" pathLength="1" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="fx-draw" />
      </svg>
      <span className="min-w-0 flex-1 truncate text-neutral-500 line-through">{task.title || 'Untitled'}</span>
    </li>
  )
}

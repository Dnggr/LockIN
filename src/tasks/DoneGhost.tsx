import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Task } from './taskModel'

/** Ids ticked a moment ago, so a list can tell "just completed" from "removed some other way". */
const justDone = new Map<string, number>()
const RECENT_MS = 400

export function markJustDone(id: string): void {
  justDone.set(id, Date.now())
}

const recent = (id: string) => Date.now() - (justDone.get(id) ?? 0) < RECENT_MS

interface Ghost { task: Task; index: number }

/**
 * Visual only. When a task just ticked leaves `list`, keeps a ghost of its row in the same spot
 * for the pop and fade-out (`data-motion="on"` only). The real task is already in Done.
 */
export function useDoneGhosts(list: Task[]): { ghosts: Ghost[]; drop(id: string): void } {
  const prev = useRef(list)
  const [ghosts, setGhosts] = useState<Ghost[]>([])
  useLayoutEffect(() => {
    const before = prev.current
    prev.current = list
    if (document.documentElement.dataset.motion !== 'on') return
    const ids = new Set(list.map((t) => t.id))
    const added = before
      .map((task, index) => ({ task, index }))
      .filter(({ task }) => !ids.has(task.id) && recent(task.id))
    if (added.length > 0) setGhosts((g) => [...g, ...added])
  }, [list])
  return { ghosts, drop: (id) => setGhosts((g) => g.filter((x) => x.task.id !== id)) }
}

/** The rows to draw: the list with each ghost put back at the index its task left from. */
export function withGhosts(list: Task[], ghosts: Ghost[]): ((Task & { ghost?: false }) | { ghost: true; task: Task })[] {
  const rows: ((Task & { ghost?: false }) | { ghost: true; task: Task })[] = [...list]
  for (const g of [...ghosts].sort((a, b) => a.index - b.index)) rows.splice(Math.min(g.index, rows.length), 0, { ghost: true, task: g.task })
  return rows
}

export function GhostRow({ task, onDone }: { task: Task; onDone(): void }) {
  // The animation is 250 ms; the timer is the backstop if animationend never fires.
  const done = useRef(onDone)
  done.current = onDone
  useEffect(() => {
    const t = setTimeout(() => done.current(), 300)
    return () => clearTimeout(t)
  }, [])
  return (
    <li
      aria-hidden="true"
      data-ghost
      className="fx-ghost pointer-events-none flex items-center gap-3 overflow-hidden py-2"
    >
      <input type="checkbox" checked disabled readOnly tabIndex={-1} className="fx-ghost-box size-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate text-neutral-500 line-through">{task.title || 'Untitled'}</span>
    </li>
  )
}

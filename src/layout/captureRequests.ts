import { useEffect } from 'react'
import { usePagesStore } from '../notes/pagesStore'
import type { CaptureResult } from '../platform'
import { addTaskFromText } from '../tasks/addTaskFromText'
import { useTasksStore } from '../tasks/tasksStore'
import { addQuickNote, QUICK_NOTES_TITLE } from '../today/QuickNote'

/** Main gives up after 4 s, so stay inside that. */
const LOADED_BUDGET_MS = 3500

/** 'Thu, Dec 17' */
function dayLabel(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}

/** Resolves true once the store has its first snapshot, false after the budget. */
function whenLoaded(store: { getState(): { loaded: boolean }; subscribe(l: () => void): () => void }): Promise<boolean> {
  if (store.getState().loaded) return Promise.resolve(true)
  return new Promise((resolve) => {
    const stop = store.subscribe(() => {
      if (!store.getState().loaded) return
      clearTimeout(timer)
      stop()
      resolve(true)
    })
    const timer = setTimeout(() => {
      stop()
      resolve(false)
    }, LOADED_BUDGET_MS)
  })
}

/**
 * A line from the global capture window: `t …` is a task (smart quick-add), anything else a quick note.
 * Waits for the first snapshot so addQuickNote cannot make a second `Quick notes` root.
 */
export async function handleCapture(text: string): Promise<CaptureResult> {
  const notReady: CaptureResult = { ok: false, message: 'LockIN is not ready. Try again.' }
  if (usePagesStore.getState().uid === null || useTasksStore.getState().uid === null) {
    return { ok: false, message: 'Log in to LockIN first.' }
  }
  const task = /^t[ \t]+([\s\S]*)$/.exec(text.trim())
  const rest = task?.[1].trim() ?? ''
  if (rest !== '') {
    if (!(await whenLoaded(useTasksStore))) return notReady
    const { date } = addTaskFromText(rest)
    return { ok: true, where: 'task', label: date ? `Added to Tasks \u00b7 ${dayLabel(date)}` : 'Added to Tasks' }
  }
  if (!(await whenLoaded(usePagesStore))) return notReady
  addQuickNote(text.trim())
  return { ok: true, where: 'note', label: `Added to ${QUICK_NOTES_TITLE}` }
}

/** Electron only: answers capture requests while signed in (AppShell is only mounted then). */
export function useCaptureRequests(): void {
  useEffect(() => {
    window.lockin?.onCapture(handleCapture)
    return () => window.lockin?.onCapture(null)
  }, [])
}

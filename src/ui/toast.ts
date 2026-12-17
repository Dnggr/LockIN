import { create } from 'zustand'

export interface ToastAction { label: string; run(): void }
interface ToastState { message: string | null; seq: number; action: ToastAction | null }

export const useToastStore = create<ToastState>(() => ({ message: null, seq: 0, action: null }))

let timer: ReturnType<typeof setTimeout> | null = null
export const TOAST_MS = 2000
/** A toast with an action (Undo) stays longer, long enough to read it and reach for the button. */
export const TOAST_ACTION_MS = 5000

let paused = false
let shownMs = TOAST_MS
/** How long a toast stays after the pointer or focus leaves it. */
export const TOAST_RESUME_MS = 2000

const arm = (ms: number) => {
  timer = setTimeout(() => {
    timer = null
    useToastStore.setState({ message: null, action: null })
  }, ms)
}

/** A-4: the toast waits while it is hovered or holds focus, so Undo can be reached. */
export function pauseToast(): void {
  paused = true
  if (timer !== null) clearTimeout(timer)
  timer = null
}

export function resumeToast(): void {
  if (!paused) return
  paused = false
  if (useToastStore.getState().message !== null) arm(Math.min(shownMs, TOAST_RESUME_MS))
}

export function dismissToast(): void {
  if (timer !== null) clearTimeout(timer)
  timer = null
  paused = false
  useToastStore.setState({ message: null, action: null })
}

/**
 * A short app-level message, shown by <Toaster/>. A new one replaces the old (and its action) and restarts the timer.
 * With `action` it shows a button (e.g. Undo); clicking runs it once and closes the toast.
 */
export function showToast(message: string, opts: { action?: ToastAction; ms?: number } = {}): void {
  if (timer !== null) clearTimeout(timer)
  const action = opts.action ?? null
  useToastStore.setState((s) => ({ message, action, seq: s.seq + 1 }))
  paused = false
  shownMs = opts.ms ?? (action ? TOAST_ACTION_MS : TOAST_MS)
  arm(shownMs)
}

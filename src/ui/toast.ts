import { create } from 'zustand'

interface ToastState { message: string | null; seq: number }

export const useToastStore = create<ToastState>(() => ({ message: null, seq: 0 }))

let timer: ReturnType<typeof setTimeout> | null = null
export const TOAST_MS = 2000

/** A short app-level message, shown by <Toaster/>. A new one replaces the old and restarts the timer. */
export function showToast(message: string): void {
  if (timer !== null) clearTimeout(timer)
  useToastStore.setState((s) => ({ message, seq: s.seq + 1 }))
  timer = setTimeout(() => {
    timer = null
    useToastStore.setState({ message: null })
  }, TOAST_MS)
}

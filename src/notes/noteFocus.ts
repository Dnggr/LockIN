import { create } from 'zustand'

export type NoteFocusTarget = 'title' | 'body'

interface NoteFocusState { pending: { id: string; target: NoteFocusTarget } | null }

/** A page that was just created or opened asks to be focused; the open note takes the request when it shows. */
export const useNoteFocus = create<NoteFocusState>(() => ({ pending: null }))

const GIVE_UP_MS = 3000
let timer: ReturnType<typeof setTimeout> | null = null

/** Title for a new page, body for the journal. Dropped after a while if the page never shows. */
export function requestNoteFocus(id: string, target: NoteFocusTarget): void {
  if (timer !== null) clearTimeout(timer)
  const pending = { id, target }
  useNoteFocus.setState({ pending })
  timer = setTimeout(() => {
    timer = null
    if (useNoteFocus.getState().pending === pending) useNoteFocus.setState({ pending: null })
  }, GIVE_UP_MS)
}

export function clearNoteFocus(): void {
  if (timer !== null) clearTimeout(timer)
  timer = null
  useNoteFocus.setState({ pending: null })
}

/** True while a new page waits for focus: single-key shortcuts must not fire into the gap. */
export const noteFocusPending = (): boolean => useNoteFocus.getState().pending !== null

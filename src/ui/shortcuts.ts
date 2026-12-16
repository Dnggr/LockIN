export interface Shortcut {
  /** Keys as shown in the sheet, in order. */
  keys: string[]
  label: string
  group: 'General' | 'Go to'
  /** For `g` + key shortcuts: where it goes. The handler is built from this, so the sheet cannot drift. */
  go?: string
}

export const SHORTCUTS: readonly Shortcut[] = [
  { keys: ['Ctrl', 'K'], label: 'Search notes or run a command', group: 'General' },
  { keys: ['?'], label: 'Show keyboard shortcuts', group: 'General' },
  { keys: ['n'], label: 'New note', group: 'General' },
  { keys: ['Esc'], label: 'Close a dialog', group: 'General' },
  { keys: ['g', 't'], label: 'Go to Today', group: 'Go to', go: '/today' },
  { keys: ['g', 'n'], label: 'Go to Notes', group: 'Go to', go: '/notes' },
  { keys: ['g', 'k'], label: 'Go to Tasks', group: 'Go to', go: '/tasks' },
  { keys: ['g', 'c'], label: 'Go to Calendar', group: 'Go to', go: '/calendar' },
  { keys: ['g', 'f'], label: 'Go to Focus', group: 'Go to', go: '/focus' },
  { keys: ['g', 'h'], label: 'Go to Health', group: 'Go to', go: '/health' },
  { keys: ['g', 's'], label: 'Go to Settings', group: 'Go to', go: '/settings' },
]

export const SEQUENCE_TIMEOUT_MS = 1000

/** Inputs, textareas, selects and contenteditable (the notes editor), including anything inside them. */
export function isTypingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof Element)) return false
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return true
  return (t as HTMLElement).isContentEditable === true || t.closest('[contenteditable=""],[contenteditable="true"]') !== null
}

const dialogOpen = (doc: Document) => doc.querySelector('[role="dialog"],[role="alertdialog"],dialog[open]') !== null

export interface ShortcutActions {
  go(path: string): void
  newNote(): void
  showHelp(): void
}

/** Single-key shortcuts (`?`, `n`, `g` then a letter). Call `handle` from a keydown listener. */
export function createShortcutHandler(actions: ShortcutActions, doc: Document = document) {
  const goKeys = new Map(SHORTCUTS.filter((s) => s.go).map((s) => [s.keys[1], s.go!]))
  let timer: ReturnType<typeof setTimeout> | null = null
  const cancel = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }
  return {
    handle(e: KeyboardEvent) {
      if (e.key === 'Shift') return
      if (e.isComposing || e.keyCode === 229 || e.repeat) return
      if (e.ctrlKey || e.altKey || e.metaKey || isTypingTarget(e.target) || dialogOpen(doc)) return cancel()
      const pending = timer !== null
      cancel()
      if (e.key === '?') return void (pending || (e.preventDefault(), actions.showHelp()))
      if (e.shiftKey) return
      const key = e.key.toLowerCase()
      if (pending) {
        const path = goKeys.get(key)
        if (path) {
          e.preventDefault()
          actions.go(path)
        }
        return
      }
      if (key === 'g') timer = setTimeout(cancel, SEQUENCE_TIMEOUT_MS)
      else if (key === 'n') {
        e.preventDefault()
        actions.newNote()
      }
    },
    dispose: cancel,
  }
}

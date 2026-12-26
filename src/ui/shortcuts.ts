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
  { keys: ['Ctrl', 'F'], label: 'Find in the open note', group: 'General' },
  { keys: ['Ctrl', 'Click'], label: 'Open a web link in a note', group: 'General' },
  { keys: ['?'], label: 'Show keyboard shortcuts', group: 'General' },
  { keys: ['n'], label: 'New note', group: 'General' },
  { keys: ['t'], label: 'New task', group: 'General' },
  { keys: ['Esc'], label: 'Close a dialog or the open task', group: 'General' },
  { keys: ['g', 't'], label: 'Go to Today', group: 'Go to', go: '/today' },
  { keys: ['g', 'j'], label: "Open today's journal", group: 'Go to', go: '/journal' },
  { keys: ['g', 'n'], label: 'Go to Notes', group: 'Go to', go: '/notes' },
  { keys: ['g', 'k'], label: 'Go to Tasks', group: 'Go to', go: '/tasks' },
  { keys: ['g', 'c'], label: 'Go to Calendar', group: 'Go to', go: '/calendar' },
  { keys: ['g', 'f'], label: 'Go to Focus', group: 'Go to', go: '/focus' },
  { keys: ['g', 'h'], label: 'Go to Health', group: 'Go to', go: '/health' },
  { keys: ['g', 'a'], label: 'Go to Stats', group: 'Go to', go: '/stats' },
  { keys: ['g', 's'], label: 'Go to Settings', group: 'Go to', go: '/settings' },
]

export const SEQUENCE_TIMEOUT_MS = 1000

const NON_TEXT_INPUTS = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'range', 'color', 'file'])

/** Text-entry targets only (a focused checkbox or button does not block shortcuts): text-like inputs, textareas, selects and contenteditable (the notes editor), including anything inside them. */
export function isTypingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof Element)) return false
  if (t.tagName === 'INPUT') return !NON_TEXT_INPUTS.has((t as HTMLInputElement).type)
  if (/^(TEXTAREA|SELECT)$/.test(t.tagName)) return true
  return (t as HTMLElement).isContentEditable === true || t.closest('[contenteditable=""],[contenteditable="true"]') !== null
}

/** The shortcut shown for a palette action, found by label so the two lists cannot drift. */
export const shortcutFor = (label: string): readonly string[] | undefined => SHORTCUTS.find((s) => s.label === label)?.keys

/** Anything that counts as an open dialog or menu (Escape closes it). */
export const OPEN_DIALOG_SELECTOR = '[role="dialog"],[role="search"],[role="alertdialog"],[role="menu"],dialog[open]'

const dialogOpen = (doc: Document) => doc.querySelector(OPEN_DIALOG_SELECTOR) !== null

export interface ShortcutActions {
  go(path: string): void
  newNote(): void
  newTask(): void
  showHelp(): void
  /** True while the app is about to move focus (a new note opening): keys are ignored so they are not taken as commands. */
  suspended?(): boolean
}

/** Single-key shortcuts (`?`, `n`, `t`, `g` then a letter). Call `handle` from a keydown listener. */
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
      if (e.ctrlKey || e.altKey || e.metaKey || isTypingTarget(e.target) || dialogOpen(doc) || actions.suspended?.()) return cancel()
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
      } else if (key === 't') {
        e.preventDefault()
        actions.newTask()
      }
    },
    dispose: cancel,
  }
}

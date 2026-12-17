import { flushAll, registerFlush } from '../sync/flushRegistry'
import { MAX_TITLE_LENGTH } from './pageModel'

export const AUTOSAVE_DELAY_MS = 2000

export interface Autosaver {
  /** (Re)start the timer for this page. */
  change(pageId: string, title: string, content: string): void
  /** Save every pending page now. */
  flush(): void
  /** Flush this page; if edited since the last copy, write a history copy. */
  close(pageId: string): void
  /**
   * If edited since the last copy, write a history copy of the latest local text now.
   * Call before replacing the open text with another device's version.
   */
  checkpoint(pageId: string): void
  /** Flush everything and write a history copy for every edited page. */
  appHidden(): void
  /** The unsaved content for this page, if any. */
  pendingContent(pageId: string): string | undefined
  /** Every page with unsaved edits, for a synchronous backup on the way out. */
  pendingEntries(): { id: string; title: string; content: string }[]
  /** Unsaved local edits exist for this page. */
  isDirty(pageId: string): boolean
  /** Clear timers. Does not save. */
  dispose(): void
}

interface Deps {
  save: (id: string, title: string, content: string) => void
  onHistory: (id: string, content: string) => void
}

export function createAutosaver({ save, onHistory }: Deps): Autosaver {
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  // Latest text per page that has not been saved yet.
  const pending = new Map<string, { title: string; content: string }>()
  // Latest content seen per page; kept after saving so close() can still copy it.
  const latest = new Map<string, string>()
  // Pages edited since their last history copy.
  const edited = new Set<string>()

  function clearTimer(id: string) {
    const t = timers.get(id)
    if (t !== undefined) {
      clearTimeout(t)
      timers.delete(id)
    }
  }

  function flushPage(id: string) {
    clearTimer(id)
    const p = pending.get(id)
    if (!p) return
    try {
      save(id, p.title, p.content)
      // A change() made during save() would have replaced the entry; only drop ours.
      if (pending.get(id) === p) pending.delete(id)
    } catch (err) {
      console.error('autosave failed', err) // stays pending so a later flush retries
    }
  }

  function copyPage(id: string) {
    if (!edited.has(id)) return
    const content = latest.get(id)
    if (content === undefined) return
    try {
      onHistory(id, content)
      edited.delete(id)
    } catch (err) {
      console.error('history copy failed', err)
    }
  }

  return {
    change(id, title, content) {
      pending.set(id, { title: title.slice(0, MAX_TITLE_LENGTH), content })
      latest.set(id, content)
      edited.add(id)
      clearTimer(id)
      timers.set(id, setTimeout(() => flushPage(id), AUTOSAVE_DELAY_MS))
    },
    flush() {
      for (const id of [...pending.keys()]) flushPage(id)
    },
    close(id) {
      flushPage(id)
      copyPage(id)
    },
    checkpoint: copyPage,
    appHidden() {
      for (const id of [...pending.keys()]) flushPage(id)
      for (const id of [...edited]) copyPage(id)
    },
    pendingContent: (id) => pending.get(id)?.content,
    pendingEntries: () => [...pending].map(([id, p]) => ({ id, title: p.title, content: p.content })),
    isDirty: (id) => pending.has(id),
    dispose() {
      for (const t of timers.values()) clearTimeout(t)
      timers.clear()
    },
  }
}

/**
 * Electron hid (tray) or minimized the window. The renderer is never throttled there, so the page
 * stays "visible" and no visibilitychange fires: flush as a hidden page would (notes and their
 * history copy, and every registered flush, e.g. an open task's pending patch).
 */
export function flushAppHidden(a: Autosaver): void {
  a.appHidden()
  flushAll()
}

/**
 * `stash` gets the unsaved notes first, synchronously: the flush below may not reach disk before the page is gone.
 * `committed` runs once the local commit has landed; it receives what `stash` returned so the copies can go.
 */
export function installExitFlush<T = void>(
  a: Autosaver,
  stash?: (entries: { id: string; title: string; content: string }[]) => T,
  committed?: (ids: string[], stashed: T) => void,
  commit?: () => Promise<void>,
): () => void {
  const hide = () => {
    const entries = a.pendingEntries()
    const stashed = stash?.(entries) as T
    a.appHidden()
    if (stash && committed && commit && entries.length > 0) {
      const ids = entries.map((e) => e.id)
      void commit().then(() => committed(ids, stashed), () => {})
    }
  }
  const onPageHide = hide
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') hide()
  }
  window.addEventListener('pagehide', onPageHide)
  document.addEventListener('visibilitychange', onVisibility)
  const unregister = registerFlush(() => a.flush())
  return () => {
    window.removeEventListener('pagehide', onPageHide)
    document.removeEventListener('visibilitychange', onVisibility)
    unregister()
  }
}

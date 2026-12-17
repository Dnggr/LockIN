import type { Page } from './pageModel'

/**
 * A reload inside the autosave window loses the typed text: the pagehide flush hands the write to
 * Firestore, but its IndexedDB commit is asynchronous and the page may be gone first. localStorage
 * is synchronous, so the text is also kept there on the way out, and re-applied on the next start
 * if the page in Firestore is still older than it.
 */
export interface PendingNote { title: string; content: string; at: number }

const key = (uid: string) => `lockin.pendingNotes.${uid}`

function read(uid: string): Record<string, PendingNote> {
  try {
    return JSON.parse(localStorage.getItem(key(uid)) ?? '{}') as Record<string, PendingNote>
  } catch {
    return {}
  }
}

/** Keeps the unsaved notes of this account. Storage that is full or blocked is ignored. */
export function stashPending(uid: string | null, entries: { id: string; title: string; content: string }[], now = Date.now()): void {
  if (!uid || entries.length === 0) return
  try {
    const all = read(uid)
    for (const e of entries) all[e.id] = { title: e.title, content: e.content, at: now }
    localStorage.setItem(key(uid), JSON.stringify(all))
  } catch { /* a convenience: the normal save still runs */ }
}

/**
 * Applies and clears the stash. A note is restored only when the stored page is older than the
 * stash, so a save that did reach the local store, or a newer edit from another device, wins.
 */
export function recoverPending(
  uid: string,
  pages: Page[],
  save: (id: string, patch: { title: string; content: string }) => void,
): number {
  const all = read(uid)
  let restored = 0
  for (const [id, n] of Object.entries(all)) {
    const page = pages.find((p) => p.id === id)
    if (!page || page.deletedAt !== null || page.updatedAt >= n.at) continue
    save(id, { title: n.title, content: n.content })
    restored++
  }
  try { localStorage.removeItem(key(uid)) } catch { /* ignore */ }
  return restored
}

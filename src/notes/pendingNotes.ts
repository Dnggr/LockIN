import type { Page } from './pageModel'

/**
 * A reload inside the autosave window loses the typed text: the pagehide flush hands the write to
 * Firestore, but its IndexedDB commit is asynchronous and the page may be gone first. localStorage
 * is synchronous, so unsaved text is also kept there on the way out. A copy is removed as soon as
 * the local commit lands, so it holds only edits that did not reach disk. On the next start it is
 * re-applied only if the stored page is still exactly the one it was typed on (same updatedAt);
 * any other change, here or on another device, discards it. No clocks are compared.
 */
export interface PendingNote { title: string; content: string; base: number; token: number }

const key = (uid: string) => `lockin.pendingNotes.${uid}`
export const PENDING_NOTES_PREFIX = 'lockin.pendingNotes.'

function read(uid: string): Record<string, PendingNote> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key(uid)) ?? '{}')
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {}
    const out: Record<string, PendingNote> = {}
    for (const [id, v] of Object.entries(raw)) {
      const n = v as Partial<PendingNote> | null
      if (n && typeof n.title === 'string' && typeof n.content === 'string' && typeof n.base === 'number' && typeof n.token === 'number') {
        out[id] = { title: n.title, content: n.content, base: n.base, token: n.token }
      }
    }
    return out
  } catch {
    return {}
  }
}

function write(uid: string, all: Record<string, PendingNote>): void {
  try {
    if (Object.keys(all).length === 0) localStorage.removeItem(key(uid))
    else localStorage.setItem(key(uid), JSON.stringify(all))
  } catch { /* quota or blocked: a convenience, the normal save still runs */ }
}

let nextToken = 0

/** Keeps the unsaved notes of this account. `base` is the page's updatedAt they were typed on. Returns a token for clearStashed. */
export function stashPending(uid: string | null, entries: { id: string; title: string; content: string; base: number }[]): number {
  const token = Date.now() * 1000 + (nextToken++ % 1000)
  if (!uid || entries.length === 0) return token
  const all = read(uid)
  for (const e of entries) all[e.id] = { title: e.title, content: e.content, base: e.base, token }
  write(uid, all)
  return token
}

/** The local commit landed: drop the copies this stash made (a newer stash of the same note stays). */
export function clearStashed(uid: string | null, ids: string[], token: number): void {
  if (!uid) return
  const all = read(uid)
  let changed = false
  for (const id of ids) {
    if (all[id]?.token === token) { delete all[id]; changed = true }
  }
  if (changed) write(uid, all)
}

/**
 * Applies what is still stashed. A note is restored only when its stored updatedAt equals the base
 * the copy was typed on. A note being edited right now (`isDirty`) is left stashed for the next start.
 */
export function recoverPending(
  uid: string,
  pages: Page[],
  apply: (page: Page, patch: { title: string; content: string }) => void,
  isDirty: (id: string) => boolean = () => false,
): number {
  const all = read(uid)
  let restored = 0
  for (const [id, n] of Object.entries(all)) {
    if (isDirty(id)) continue
    delete all[id]
    const page = pages.find((p) => p.id === id)
    if (!page || page.deletedAt !== null || page.updatedAt !== n.base) continue
    apply(page, { title: n.title, content: n.content })
    restored++
  }
  write(uid, all)
  return restored
}

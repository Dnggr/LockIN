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
 * Applies what is still stashed, deciding against `getPage` (the cache, not the store: the store lags it).
 * A copy is restored only when the page's updatedAt equals the base it was typed on. Otherwise it is
 * discarded through `discard`, so the text can go to history. A note being edited right now (`isDirty`),
 * or one the cache cannot tell about (getPage throws), stays stashed for the next start.
 */
export async function recoverPending(
  uid: string,
  getPage: (id: string) => Promise<Page | null>,
  actions: {
    apply: (page: Page, patch: { title: string; content: string }) => void
    discard: (page: Page | null, note: PendingNote) => void
    isDirty?: (id: string) => boolean
  },
): Promise<number> {
  const start = read(uid)
  const done: Array<[string, number]> = []
  let restored = 0
  for (const [id, n] of Object.entries(start)) {
    if (actions.isDirty?.(id)) continue
    let page: Page | null
    try {
      page = await getPage(id)
    } catch {
      continue
    }
    done.push([id, n.token])
    if (page && page.deletedAt === null && page.updatedAt === n.base) {
      actions.apply(page, { title: n.title, content: n.content })
      restored++
    } else {
      actions.discard(page, n)
    }
  }
  // A hide during the awaits may have stashed a newer copy of a note: only drop what was handled.
  const now = read(uid)
  for (const [id, token] of done) if (now[id]?.token === token) delete now[id]
  write(uid, now)
  return restored
}

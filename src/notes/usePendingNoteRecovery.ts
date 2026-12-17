import { useEffect } from 'react'
import { isOnline } from '../sync/index'
import { recoverPending } from './pendingNotes'
import { getDeviceName } from '../platform'
import { autosaver } from './autosaverInstance'
import { saveVersion } from './versionsRepo'
import { readPageFromCache, savePage } from './pagesRepo'
import { usePagesStore } from './pagesStore'

/** One recovery per user at a time (StrictMode runs effects twice in development). */
const running = new Set<string>()

/**
 * Once the notes are in (and the server has answered, so a newer edit elsewhere is seen), re-applies text a
 * reload cut off. Decided against the page in the on-device cache, not the store (the store lags it).
 * A copy that cannot be applied goes to the note's history instead of being dropped.
 */
export function usePendingNoteRecovery(): void {
  const uid = usePagesStore((s) => s.uid)
  const ready = usePagesStore((s) => s.loaded && (s.serverSynced || !isOnline()))
  useEffect(() => {
    if (!uid || !ready || running.has(uid)) return
    running.add(uid)
    const ctx = usePagesStore.getState().ctx()
    const device = getDeviceName()
    void recoverPending(uid, (id) => readPageFromCache(ctx, id), {
      // Through the normal paths: history keeps the text this replaces and the recovered text.
      apply: (page, patch) => {
        if (page.content !== patch.content) saveVersion(ctx, page.id, page.content, device)
        savePage(ctx, page.id, patch)
        saveVersion(ctx, page.id, patch.content, device)
      },
      discard: (page, note) => {
        if (page && page.content !== note.content) saveVersion(ctx, page.id, note.content, device)
      },
      isDirty: (id) => autosaver.isDirty(id),
    }).finally(() => running.delete(uid))
  }, [uid, ready])
}

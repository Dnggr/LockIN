import { useEffect } from 'react'
import { isOnline } from '../sync/index'
import { recoverPending } from './pendingNotes'
import { getDeviceName } from '../platform'
import { autosaver } from './autosaverInstance'
import { saveVersion } from './versionsRepo'
import { savePage } from './pagesRepo'
import { usePagesStore } from './pagesStore'

/** Once the notes are in (and the server has answered, so a newer edit elsewhere is seen), re-applies text a reload cut off. */
export function usePendingNoteRecovery(): void {
  const uid = usePagesStore((s) => s.uid)
  const ready = usePagesStore((s) => s.loaded && (s.serverSynced || !isOnline()))
  useEffect(() => {
    if (!uid || !ready) return
    const { pages, ctx } = usePagesStore.getState()
    recoverPending(uid, pages, (page, patch) => {
      // Through the normal paths: history keeps the text this replaces and the recovered text.
      if (page.content !== patch.content) saveVersion(ctx(), page.id, page.content, getDeviceName())
      savePage(ctx(), page.id, patch)
      saveVersion(ctx(), page.id, patch.content, getDeviceName())
    }, (id) => autosaver.isDirty(id))
  }, [uid, ready])
}

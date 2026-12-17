import { useEffect } from 'react'
import { isOnline } from '../sync/index'
import { recoverPending } from './pendingNotes'
import { savePage } from './pagesRepo'
import { usePagesStore } from './pagesStore'

/** Once the notes are in (and the server has answered, so a newer edit elsewhere is seen), re-applies text a reload cut off. */
export function usePendingNoteRecovery(): void {
  const uid = usePagesStore((s) => s.uid)
  const ready = usePagesStore((s) => s.loaded && (s.serverSynced || !isOnline()))
  useEffect(() => {
    if (!uid || !ready) return
    const { pages, ctx } = usePagesStore.getState()
    recoverPending(uid, pages, (id, patch) => savePage(ctx(), id, patch))
  }, [uid, ready])
}

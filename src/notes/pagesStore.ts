import { create } from 'zustand'
import { db } from '../firebase/app'
import { syncTracker } from '../sync/index'
import { createSyncCursor } from '../sync/syncCursor'
import type { Page } from './pageModel'
import { listenLocalPages, listenRemoteChanges, type RepoCtx } from './pagesRepo'

export const REMOTE_RETRY_MS = 5000

interface PagesState {
  pages: Page[]
  loaded: boolean
  uid: string | null
  /** Starts both listeners for this user. Returns the cleanup. */
  start(uid: string): () => void
  /** Repo context for writes. Throws if the store has not been started. */
  ctx(): RepoCtx
}

// Cleanup of the running session, so a second start() cannot leak listeners.
let stopCurrent: (() => void) | null = null

export const usePagesStore = create<PagesState>()((set, get) => ({
  pages: [],
  loaded: false,
  uid: null,

  start(uid) {
    stopCurrent?.()
    set({ uid, pages: [], loaded: false })
    const ctx = get().ctx()
    let active = true

    // The tracker starts at Synced; writes queued by an earlier session must still show.
    syncTracker.notifyPending()

    const stopLocal = listenLocalPages(ctx, (pages, hasPendingWrites) => {
      if (!active) return
      set({ pages, loaded: true })
      if (hasPendingWrites) syncTracker.notifyPending()
    })

    const cursor = createSyncCursor(localStorage, uid)
    let retry: ReturnType<typeof setTimeout> | null = null
    let stopRemote = subscribeRemote()

    function subscribeRemote() {
      return listenRemoteChanges(ctx, cursor, (err) => {
        console.error('listenRemoteChanges failed', err)
        if (!active || retry !== null) return
        retry = setTimeout(() => {
          retry = null
          if (!active) return
          stopRemote()
          stopRemote = subscribeRemote()
        }, REMOTE_RETRY_MS)
      })
    }

    const stop = () => {
      if (!active) return // already stopped (e.g. by a later start)
      active = false
      if (retry !== null) clearTimeout(retry)
      retry = null
      stopLocal()
      stopRemote()
      if (stopCurrent === stop) {
        stopCurrent = null
        set({ uid: null, pages: [], loaded: false })
      }
    }
    stopCurrent = stop
    return stop
  },

  ctx() {
    const uid = get().uid
    if (uid === null) throw new Error('pagesStore not started')
    return { db, uid, run: (op) => syncTracker.run(op) }
  },
}))

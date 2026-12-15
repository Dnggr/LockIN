import { create } from 'zustand'
import { db } from '../firebase/app'
import { isOnline, syncTracker } from '../sync/index'
import { createSyncCursor } from '../sync/syncCursor'
import type { Page } from './pageModel'
import { listenLocalPages, listenRemoteChanges, type RepoCtx } from './pagesRepo'

export const REMOTE_RETRY_MS = 5000

interface PagesState {
  pages: Page[]
  loaded: boolean
  /**
   * The delta listener has had a server answer this session, or the device is offline with pages
   * in its cache. Until then an empty page list may only mean "not downloaded yet".
   */
  serverSynced: boolean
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
  serverSynced: false,
  uid: null,

  start(uid) {
    stopCurrent?.()
    set({ uid, pages: [], loaded: false, serverSynced: false })
    const ctx = get().ctx()
    let active = true

    // The tracker starts at Synced; writes queued by an earlier session must still show.
    syncTracker.notifyPending()

    // Remote first: the local callback may restart it.
    const cursor = createSyncCursor(localStorage, uid)
    let retry: ReturnType<typeof setTimeout> | null = null
    let stopRemote = subscribeRemote()

    function subscribeRemote() {
      return listenRemoteChanges(
        ctx,
        cursor,
        (err) => {
          console.error('listenRemoteChanges failed', err)
          if (!active || retry !== null) return
          retry = setTimeout(() => {
            retry = null
            if (!active) return
            stopRemote()
            stopRemote = subscribeRemote()
          }, REMOTE_RETRY_MS)
        },
        () => {
          if (active && !get().serverSynced) set({ serverSynced: true })
        },
      )
    }

    /** Pull every page again: the cache lost what the cursor says this device already has. */
    function resubscribeFromZero() {
      cursor.clear()
      if (retry !== null) clearTimeout(retry)
      retry = null
      stopRemote()
      stopRemote = subscribeRemote()
    }

    let firstLocal = true
    const stopLocal = listenLocalPages(ctx, (pages, hasPendingWrites) => {
      if (!active) return
      if (firstLocal) {
        firstLocal = false
        // Persistence can fall back to a memory cache (IndexedDB still leased right after a hard kill).
        if (pages.length === 0 && cursor.get().toMillis() > 0) resubscribeFromZero()
      }
      set({ pages, loaded: true })
      if (pages.length > 0 && !isOnline() && !get().serverSynced) set({ serverSynced: true })
      if (hasPendingWrites) syncTracker.notifyPending()
    })

    const stop = () => {
      if (!active) return // already stopped (e.g. by a later start)
      active = false
      if (retry !== null) clearTimeout(retry)
      retry = null
      stopLocal()
      stopRemote()
      if (stopCurrent === stop) {
        stopCurrent = null
        set({ uid: null, pages: [], loaded: false, serverSynced: false })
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

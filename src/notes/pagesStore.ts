import { create } from 'zustand'
import { db } from '../firebase/app'
import { isOnline, syncTracker } from '../sync/index'
import { startCollectionSync } from '../sync/collectionSync'
import type { Page } from './pageModel'
import { onRecentSaves, withRecentSaves } from './recentSaves'
import { listenLocalPages, listenRemoteChanges, type RepoCtx } from './pagesRepo'

export { REMOTE_RETRY_MS } from '../sync/collectionSync'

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

    let listed: Page[] | null = null
    const show = () => { if (listed) set({ pages: withRecentSaves(listed), loaded: true }) }
    const stopRecent = onRecentSaves(show)

    const stopSync = startCollectionSync<Page>({
      ctx,
      uid,
      collection: 'pages',
      onItems: (pages) => {
        listed = pages
        show()
      },
      onServerSynced: () => { if (!get().serverSynced) set({ serverSynced: true }) },
      isOnline,
      notifyPending: () => syncTracker.notifyPending(),
      listenLocal: listenLocalPages,
      listenRemote: listenRemoteChanges,
    })

    const stop = () => {
      if (!active) return // already stopped (e.g. by a later start)
      active = false
      stopSync()
      stopRecent()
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

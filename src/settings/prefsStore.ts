import { create } from 'zustand'
import { db } from '../firebase/app'
import { syncTracker } from '../sync/index'
import type { RepoCtx } from '../sync/collectionSync'
import { DEFAULT_PREFS, listenPrefs, setPrefsDoc, type Prefs } from './prefsRepo'

interface PrefsState {
  /** Defaults until a valid doc is seen. */
  prefs: Prefs
  uid: string | null
  /** The first snapshot (or cache read) has arrived: `prefs` is real, not the defaults. */
  loaded: boolean
  start(uid: string): () => void
  /** Never awaited: the screen updates from the local snapshot. */
  setPrefs(patch: Partial<Prefs>): void
}

let stopCurrent: (() => void) | null = null

export const usePrefsStore = create<PrefsState>()((set, get) => ({
  prefs: DEFAULT_PREFS,
  uid: null,
  loaded: false,

  start(uid) {
    stopCurrent?.()
    set({ uid, prefs: DEFAULT_PREFS, loaded: false })
    const stopListen = listenPrefs(ctxFor(uid), (p) => set({ prefs: p ?? DEFAULT_PREFS, loaded: true }))
    let active = true
    const stop = () => {
      if (!active) return
      active = false
      stopListen()
      if (stopCurrent === stop) {
        stopCurrent = null
        set({ uid: null, prefs: DEFAULT_PREFS, loaded: false })
      }
    }
    stopCurrent = stop
    return stop
  },

  setPrefs(patch) {
    const uid = get().uid
    if (uid === null) throw new Error('prefsStore not started')
    setPrefsDoc(ctxFor(uid), patch)
  },
}))

const ctxFor = (uid: string): RepoCtx => ({ db, uid, run: (op) => syncTracker.run(op) })

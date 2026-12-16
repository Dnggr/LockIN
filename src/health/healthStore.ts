import { create } from 'zustand'
import { db } from '../firebase/app'
import { isOnline, syncTracker } from '../sync/index'
import { startCollectionSync, type RepoCtx } from '../sync/collectionSync'
import type { DateStr } from '../tasks/dates'
import type { HealthDay } from './healthModel'
import { toHealthDay } from './healthRepo'

interface HealthState {
  days: HealthDay[]
  byDate: Record<DateStr, HealthDay>
  loaded: boolean
  /** The delta listener has had a server answer this session. Until then an empty day may only mean "not downloaded yet". */
  serverSynced: boolean
  uid: string | null
  start(uid: string): () => void
  /** Repo context for writes. Throws if the store has not been started. */
  ctx(): RepoCtx
}

let stopCurrent: (() => void) | null = null

export const useHealthStore = create<HealthState>()((set, get) => ({
  days: [],
  byDate: {},
  loaded: false,
  serverSynced: false,
  uid: null,

  start(uid) {
    stopCurrent?.()
    set({ uid, days: [], byDate: {}, loaded: false, serverSynced: false })
    const ctx = get().ctx()
    let active = true

    const stopSync = startCollectionSync<HealthDay>({
      ctx,
      uid,
      collection: 'health',
      toModel: toHealthDay,
      onItems: (days) => set({ days, byDate: Object.fromEntries(days.map((d) => [d.date, d])), loaded: true }),
      onServerSynced: () => { if (!get().serverSynced) set({ serverSynced: true }) },
      isOnline,
      notifyPending: () => syncTracker.notifyPending(),
    })

    const stop = () => {
      if (!active) return
      active = false
      stopSync()
      if (stopCurrent === stop) {
        stopCurrent = null
        set({ uid: null, days: [], byDate: {}, loaded: false, serverSynced: false })
      }
    }
    stopCurrent = stop
    return stop
  },

  ctx() {
    const uid = get().uid
    if (uid === null) throw new Error('healthStore not started')
    return { db, uid, run: (op) => syncTracker.run(op) }
  },
}))

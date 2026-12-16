import { create } from 'zustand'
import { db } from '../firebase/app'
import { isOnline, syncTracker } from '../sync/index'
import { startCollectionSync, type RepoCtx } from '../sync/collectionSync'
import { toEntry, toLog } from './hoursRepo'
import type { HoursEntry, HoursLog } from './ojtModel'

interface HoursState {
  /** Trashed items included: filter on deletedAt. */
  logs: HoursLog[]
  entries: HoursEntry[]
  loaded: boolean
  serverSynced: boolean
  uid: string | null
  start(uid: string): () => void
  /** Repo context for writes. Throws if the store has not been started. */
  ctx(): RepoCtx
}

let stopCurrent: (() => void) | null = null

export const useHoursStore = create<HoursState>()((set, get) => ({
  logs: [],
  entries: [],
  loaded: false,
  serverSynced: false,
  uid: null,

  start(uid) {
    stopCurrent?.()
    set({ uid, logs: [], entries: [], loaded: false, serverSynced: false })
    const ctx = get().ctx()
    const got = { logs: false, entries: false }
    const delivered = (key: keyof typeof got) => {
      got[key] = true
      return got.logs && got.entries
    }
    const synced = { logs: false, entries: false }
    const serverAnswered = (key: keyof typeof synced) => () => {
      synced[key] = true
      if (synced.logs && synced.entries && !get().serverSynced) set({ serverSynced: true })
    }
    const common = { ctx, uid, isOnline, notifyPending: () => syncTracker.notifyPending() }
    const stops = [
      startCollectionSync<HoursLog>({
        ...common,
        collection: 'hoursLogs',
        onServerSynced: serverAnswered('logs'),
        toModel: toLog,
        onItems: (logs) => set({ logs, loaded: delivered('logs') }),
      }),
      startCollectionSync<HoursEntry>({
        ...common,
        collection: 'hoursEntries',
        onServerSynced: serverAnswered('entries'),
        toModel: toEntry,
        onItems: (entries) => set({ entries, loaded: delivered('entries') }),
      }),
    ]
    let active = true
    const stop = () => {
      if (!active) return
      active = false
      stops.forEach((s) => s())
      if (stopCurrent === stop) {
        stopCurrent = null
        set({ uid: null, logs: [], entries: [], loaded: false, serverSynced: false })
      }
    }
    stopCurrent = stop
    return stop
  },

  ctx() {
    const uid = get().uid
    if (uid === null) throw new Error('hoursStore not started')
    return { db, uid, run: (op) => syncTracker.run(op) }
  },
}))

/** Empty lists mean "none" only once the server has answered, or the device is offline with its cache loaded. */
export function useHoursReady(): boolean {
  return useHoursStore((s) => s.loaded && (s.serverSynced || !isOnline()))
}

import { create } from 'zustand'
import { db } from '../firebase/app'
import { isOnline, syncTracker } from '../sync/index'
import { startCollectionSync, type RepoCtx } from '../sync/collectionSync'
import type { QueryDocumentSnapshot } from 'firebase/firestore'

export interface FocusSession { id: string; taskId: string | null; startedAt: number; endedAt: number; minutes: number }

export function toSession(snap: QueryDocumentSnapshot): FocusSession | null {
  const d = snap.data({ serverTimestamps: 'none' })
  if (d.deletedAt != null) return null
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
  return { id: snap.id, taskId: typeof d.taskId === 'string' ? d.taskId : null, startedAt: num(d.startedAt), endedAt: num(d.endedAt), minutes: num(d.minutes) }
}

interface FocusState {
  sessions: FocusSession[]
  loaded: boolean
  serverSynced: boolean
  uid: string | null
  start(uid: string): () => void
  ctx(): RepoCtx
}

let stopCurrent: (() => void) | null = null

/** R8: read side of focusSessions (Phase 3 only wrote them). */
export const useFocusStore = create<FocusState>()((set, get) => ({
  sessions: [],
  loaded: false,
  serverSynced: false,
  uid: null,

  start(uid) {
    stopCurrent?.()
    set({ uid, sessions: [], loaded: false, serverSynced: false })
    const ctx = get().ctx()
    const stopSync = startCollectionSync<FocusSession | null>({
      ctx,
      uid,
      isOnline,
      notifyPending: () => syncTracker.notifyPending(),
      collection: 'focusSessions',
      onServerSynced: () => {
        if (!get().serverSynced) set({ serverSynced: true })
      },
      toModel: toSession,
      onItems: (items) => set({ sessions: items.filter((s): s is FocusSession => s !== null), loaded: true }),
    })
    let active = true
    const stop = () => {
      if (!active) return
      active = false
      stopSync()
      if (stopCurrent === stop) {
        stopCurrent = null
        set({ uid: null, sessions: [], loaded: false, serverSynced: false })
      }
    }
    stopCurrent = stop
    return stop
  },

  ctx() {
    const uid = get().uid
    if (uid === null) throw new Error('focusStore not started')
    return { db, uid, run: (op) => syncTracker.run(op) }
  },
}))

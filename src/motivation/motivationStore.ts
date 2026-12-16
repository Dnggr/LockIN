import { create } from 'zustand'
import { db } from '../firebase/app'
import { isOnline, syncTracker } from '../sync/index'
import { startCollectionSync, type RepoCtx } from '../sync/collectionSync'
import { toGoal } from './goalsRepo'
import { toHabit } from './habitsRepo'
import type { Goal, Habit, Quote } from './motivationModel'
import { toQuote } from './quotesRepo'

interface MotivationState {
  /** Trashed items included: filter on deletedAt. */
  habits: Habit[]
  goals: Goal[]
  quotes: Quote[]
  /** True once habits, goals and quotes have each delivered their first snapshot. */
  loaded: boolean
  /** All three listeners have had a server answer this session. Until then an empty list may only mean "not downloaded yet". */
  serverSynced: boolean
  uid: string | null
  start(uid: string): () => void
  /** Repo context for writes. Throws if the store has not been started. */
  ctx(): RepoCtx
}

let stopCurrent: (() => void) | null = null

export const useMotivationStore = create<MotivationState>()((set, get) => ({
  habits: [],
  goals: [],
  quotes: [],
  loaded: false,
  serverSynced: false,
  uid: null,

  start(uid) {
    stopCurrent?.()
    set({ uid, habits: [], goals: [], quotes: [], loaded: false, serverSynced: false })
    const ctx = get().ctx()
    let active = true
    const got = { habits: false, goals: false, quotes: false }
    const delivered = (key: keyof typeof got) => {
      got[key] = true
      return got.habits && got.goals && got.quotes
    }
    const synced = { habits: false, goals: false, quotes: false }
    const serverAnswered = (key: keyof typeof synced) => () => {
      synced[key] = true
      if (synced.habits && synced.goals && synced.quotes && !get().serverSynced) set({ serverSynced: true })
    }
    const common = { ctx, uid, isOnline, notifyPending: () => syncTracker.notifyPending() }

    const stops = [
      startCollectionSync<Habit>({
        ...common,
        collection: 'habits',
        onServerSynced: serverAnswered('habits'),
        toModel: toHabit,
        onItems: (habits) => set({ habits, loaded: delivered('habits') }),
      }),
      startCollectionSync<Goal>({
        ...common,
        collection: 'goals',
        onServerSynced: serverAnswered('goals'),
        toModel: toGoal,
        onItems: (goals) => set({ goals, loaded: delivered('goals') }),
      }),
      startCollectionSync<Quote>({
        ...common,
        collection: 'quotes',
        onServerSynced: serverAnswered('quotes'),
        toModel: toQuote,
        onItems: (quotes) => set({ quotes, loaded: delivered('quotes') }),
      }),
    ]

    const stop = () => {
      if (!active) return
      active = false
      stops.forEach((s) => s())
      if (stopCurrent === stop) {
        stopCurrent = null
        set({ uid: null, habits: [], goals: [], quotes: [], loaded: false, serverSynced: false })
      }
    }
    stopCurrent = stop
    return stop
  },

  ctx() {
    const uid = get().uid
    if (uid === null) throw new Error('motivationStore not started')
    return { db, uid, run: (op) => syncTracker.run(op) }
  },
}))

/** Empty lists mean "none" only once the server has answered, or the device is offline with its cache loaded. */
export function useMotivationReady(): boolean {
  return useMotivationStore((s) => s.loaded && (s.serverSynced || !isOnline()))
}

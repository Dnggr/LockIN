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
  uid: null,

  start(uid) {
    stopCurrent?.()
    set({ uid, habits: [], goals: [], quotes: [], loaded: false })
    const ctx = get().ctx()
    let active = true
    const got = { habits: false, goals: false, quotes: false }
    const delivered = (key: keyof typeof got) => {
      got[key] = true
      return got.habits && got.goals && got.quotes
    }
    const common = { ctx, uid, onServerSynced: () => {}, isOnline, notifyPending: () => syncTracker.notifyPending() }

    const stops = [
      startCollectionSync<Habit>({
        ...common,
        collection: 'habits',
        toModel: toHabit,
        onItems: (habits) => set({ habits, loaded: delivered('habits') }),
      }),
      startCollectionSync<Goal>({
        ...common,
        collection: 'goals',
        toModel: toGoal,
        onItems: (goals) => set({ goals, loaded: delivered('goals') }),
      }),
      startCollectionSync<Quote>({
        ...common,
        collection: 'quotes',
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
        set({ uid: null, habits: [], goals: [], quotes: [], loaded: false })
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

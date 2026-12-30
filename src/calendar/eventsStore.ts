import { create } from 'zustand'
import { db } from '../firebase/app'
import { isOnline, syncTracker } from '../sync/index'
import { startCollectionSync, type RepoCtx } from '../sync/collectionSync'
import { mergeCalendars, type Calendar } from './calendars'
import type { CalEvent } from './eventModel'
import { toCalendar, toEvent } from './eventsRepo'

interface EventsState {
  /** Trashed events included: filter on deletedAt. */
  events: CalEvent[]
  calendars: Calendar[]
  /** The events have been read from this device. */
  loaded: boolean
  /** The server has answered this session, or the device is offline with events in its cache. */
  serverSynced: boolean
  uid: string | null
  start(uid: string): () => void
  /** Repo context for writes. Throws if the store has not been started. */
  ctx(): RepoCtx
}

let stopCurrent: (() => void) | null = null
const EMPTY = { events: [] as CalEvent[], calendars: mergeCalendars([]), loaded: false, serverSynced: false }

export const useEventsStore = create<EventsState>()((set, get) => ({
  ...EMPTY,
  uid: null,

  start(uid) {
    stopCurrent?.()
    set({ ...EMPTY, uid })
    let active = true
    const common = { ctx: get().ctx(), uid, isOnline, notifyPending: () => syncTracker.notifyPending() }
    const stops = [
      startCollectionSync<CalEvent | null>({
        ...common,
        collection: 'events',
        toModel: toEvent,
        onItems: (items) => set({ events: items.filter((e) => e !== null), loaded: true }),
        onServerSynced: () => set({ serverSynced: true }),
      }),
      startCollectionSync<Partial<Calendar> & { id: string }>({
        ...common,
        collection: 'calendars',
        toModel: toCalendar,
        onItems: (docs) => set({ calendars: mergeCalendars(docs) }),
        onServerSynced: () => {},
      }),
    ]
    const stop = () => {
      if (!active) return
      active = false
      stops.forEach((s) => s())
      if (stopCurrent === stop) {
        stopCurrent = null
        set({ ...EMPTY, uid: null })
      }
    }
    stopCurrent = stop
    return stop
  },

  ctx() {
    const uid = get().uid
    if (uid === null) throw new Error('eventsStore not started')
    return { db, uid, run: (op) => syncTracker.run(op) }
  },
}))

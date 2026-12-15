import { create } from 'zustand'
import { db } from '../firebase/app'
import { isOnline, syncTracker } from '../sync/index'
import { startCollectionSync, type RepoCtx } from '../sync/collectionSync'
import type { Task } from './taskModel'
import { toTask } from './tasksRepo'

interface TasksState {
  tasks: Task[]
  loaded: boolean
  /**
   * The delta listener has had a server answer this session, or the device is offline with tasks
   * in its cache. Until then an empty list may only mean "not downloaded yet".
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

export const useTasksStore = create<TasksState>()((set, get) => ({
  tasks: [],
  loaded: false,
  serverSynced: false,
  uid: null,

  start(uid) {
    stopCurrent?.()
    set({ uid, tasks: [], loaded: false, serverSynced: false })
    const ctx = get().ctx()
    let active = true

    const stopSync = startCollectionSync<Task>({
      ctx,
      uid,
      collection: 'tasks',
      toModel: toTask,
      onItems: (tasks) => set({ tasks, loaded: true }),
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
        set({ uid: null, tasks: [], loaded: false, serverSynced: false })
      }
    }
    stopCurrent = stop
    return stop
  },

  ctx() {
    const uid = get().uid
    if (uid === null) throw new Error('tasksStore not started')
    return { db, uid, run: (op) => syncTracker.run(op) }
  },
}))

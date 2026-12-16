import { create } from 'zustand'
import { db } from '../firebase/app'
import { isOnline, syncTracker } from '../sync/index'
import { startCollectionSync, type RepoCtx } from '../sync/collectionSync'
import type { NoteTemplate } from './noteTemplates'
import { toTemplate } from './templatesRepo'

interface TemplatesState {
  /** Own templates, trashed ones included: filter on deletedAt. */
  templates: NoteTemplate[]
  loaded: boolean
  serverSynced: boolean
  uid: string | null
  start(uid: string): () => void
  /** Repo context for writes. Throws if the store has not been started. */
  ctx(): RepoCtx
}

let stopCurrent: (() => void) | null = null

export const useTemplatesStore = create<TemplatesState>()((set, get) => ({
  templates: [],
  loaded: false,
  serverSynced: false,
  uid: null,

  start(uid) {
    stopCurrent?.()
    set({ uid, templates: [], loaded: false, serverSynced: false })
    const ctx = get().ctx()
    const stopSync = startCollectionSync<NoteTemplate>({
      ctx,
      uid,
      isOnline,
      notifyPending: () => syncTracker.notifyPending(),
      collection: 'templates',
      onServerSynced: () => {
        if (!get().serverSynced) set({ serverSynced: true })
      },
      toModel: toTemplate,
      onItems: (templates) => set({ templates, loaded: true }),
    })
    let active = true
    const stop = () => {
      if (!active) return
      active = false
      stopSync()
      if (stopCurrent === stop) {
        stopCurrent = null
        set({ uid: null, templates: [], loaded: false, serverSynced: false })
      }
    }
    stopCurrent = stop
    return stop
  },

  ctx() {
    const uid = get().uid
    if (uid === null) throw new Error('templatesStore not started')
    return { db, uid, run: (op) => syncTracker.run(op) }
  },
}))

/** Empty lists mean "none" only once the server has answered, or the device is offline with its cache loaded. */
export function useTemplatesReady(): boolean {
  return useTemplatesStore((s) => s.loaded && (s.serverSynced || !isOnline()))
}

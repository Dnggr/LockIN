import {
  collection,
  onSnapshot,
  query,
  Timestamp,
  where,
  type Firestore,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore'
import { isLocalMode } from '../firebase/mode'
import { reportListenError } from './authErrorHook'
import { createSyncCursor, type SyncCursor } from './syncCursor'

export interface RepoCtx { db: Firestore; uid: string; run: (op: () => Promise<unknown>) => void }

export const REMOTE_RETRY_MS = 5000

const col = (ctx: RepoCtx, name: string) => collection(ctx.db, 'users', ctx.uid, name)

/** Everything in the collection from the on-device cache only, deleted docs included, purged tombstones excluded. Never reads from the server. */
export function listenLocal<T>(
  ctx: RepoCtx,
  collectionName: string,
  toModel: (s: QueryDocumentSnapshot) => T,
  cb: (items: T[], hasPendingWrites: boolean) => void,
  onError: (err: Error) => void = (err) => console.error(`listenLocal ${collectionName} failed`, err),
): Unsubscribe {
  return onSnapshot(
    col(ctx, collectionName),
    { source: 'cache', includeMetadataChanges: true },
    // A purged item is a tombstone (purgedAt): kept so other devices learn of the delete, never shown.
    (snap) => cb(snap.docs.filter((d) => typeof d.get('purgedAt') !== 'number').map(toModel), snap.metadata.hasPendingWrites),
    onError,
  )
}

/**
 * Pulls docs changed on the server since the cursor into the cache. Renders nothing.
 * onServerSnapshot runs on every snapshot that came from the server, even one with no changes.
 */
export function listenRemoteChanges(
  ctx: RepoCtx,
  collectionName: string,
  cursor: SyncCursor,
  onError: (err: Error) => void = (err) => console.error(`listenRemoteChanges ${collectionName} failed`, err),
  onServerSnapshot: () => void = () => {},
): Unsubscribe {
  const q = query(col(ctx, collectionName), where('syncedAt', '>', cursor.get()))
  return onSnapshot(
    q,
    // Without metadata changes, a reconnect that brings no new docs raises no snapshot at all.
    { includeMetadataChanges: true },
    (snap) => {
      if (snap.metadata.fromCache) return
      onServerSnapshot()
      let max: Timestamp | null = null
      for (const d of snap.docs) {
        if (d.metadata.hasPendingWrites) continue
        const t: unknown = d.get('syncedAt', { serverTimestamps: 'none' })
        if (t instanceof Timestamp && (max === null || t.toMillis() > max.toMillis())) max = t
      }
      if (max) cursor.advance(max)
    },
    onError,
  )
}

export interface CollectionSyncOptions<T> {
  ctx: RepoCtx
  uid: string
  collection: string
  /** Required unless listenLocal is overridden. */
  toModel?: (s: QueryDocumentSnapshot) => T
  /** Every local (cache) snapshot. */
  onItems(items: T[]): void
  /**
   * Called when the delta listener has had a server answer this session, or the device is offline with
   * items in its cache. Until then an empty list may only mean "not downloaded yet". May be called repeatedly.
   */
  onServerSynced(): void
  isOnline: () => boolean
  /** Tells the sync tracker that writes are queued. */
  notifyPending: () => void
  storage?: Storage
  /** Overrides for the two listeners (a collection with its own typed wrappers). */
  listenLocal?: (ctx: RepoCtx, cb: (items: T[], hasPendingWrites: boolean) => void) => Unsubscribe
  listenRemote?: (ctx: RepoCtx, cursor: SyncCursor, onError: (err: Error) => void, onServerSnapshot: () => void) => Unsubscribe
}

/** Starts the local + delta listener pair for one collection. Returns the cleanup. */
export function startCollectionSync<T>(opts: CollectionSyncOptions<T>): () => void {
  const { ctx, uid, isOnline, notifyPending } = opts
  const { toModel } = opts
  if (!toModel && !opts.listenLocal) throw new Error('startCollectionSync needs toModel or listenLocal')
  const local = opts.listenLocal ?? ((c, cb) => listenLocal(c, opts.collection, toModel!, cb))
  const remote = opts.listenRemote ?? ((c, cur, onErr, onSrv) => listenRemoteChanges(c, opts.collection, cur, onErr, onSrv))
  let active = true
  let synced = false
  const markSynced = () => {
    if (active && !synced) {
      synced = true
      opts.onServerSynced()
    }
  }

  // The tracker starts at Synced; writes queued by an earlier session must still show.
  notifyPending()

  // Remote first: the local callback may restart it.
  const cursor = createSyncCursor(opts.storage ?? localStorage, uid, opts.collection)
  let retry: ReturnType<typeof setTimeout> | null = null
  let stopRemote = isLocalMode() ? () => {} : subscribeRemote()

  function subscribeRemote() {
    return remote(
      ctx,
      cursor,
      (err) => {
        console.error(`listenRemoteChanges ${opts.collection} failed`, err)
        reportListenError(err)
        if (!active || retry !== null) return
        retry = setTimeout(() => {
          retry = null
          if (!active) return
          stopRemote()
          stopRemote = subscribeRemote()
        }, REMOTE_RETRY_MS)
      },
      markSynced,
    )
  }

  /** Pull everything again: the cache lost what the cursor says this device already has. */
  function resubscribeFromZero() {
    cursor.clear()
    if (retry !== null) clearTimeout(retry)
    retry = null
    stopRemote()
    stopRemote = subscribeRemote()
  }

  let firstLocal = true
  const stopLocal = local(ctx, (items, hasPendingWrites) => {
    if (!active) return
    if (firstLocal) {
      firstLocal = false
      // Persistence can fall back to a memory cache (IndexedDB still leased right after a hard kill).
      if (items.length === 0 && cursor.get().toMillis() > 0) resubscribeFromZero()
    }
    opts.onItems(items)
    // Without an account this device is the whole truth, an empty list included.
    if (isLocalMode() || (items.length > 0 && !isOnline())) markSynced()
    if (hasPendingWrites) notifyPending()
  })

  return () => {
    if (!active) return
    active = false
    if (retry !== null) clearTimeout(retry)
    retry = null
    stopLocal()
    stopRemote()
  }
}

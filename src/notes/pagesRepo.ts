import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
  type DocumentData,
  type Firestore,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore'
import type { SyncCursor } from '../sync/syncCursor'
import { descendantIds, MAX_TITLE_LENGTH, type Page } from './pageModel'

export interface RepoCtx { db: Firestore; uid: string; run: (op: () => Promise<unknown>) => void }

type PagePatch = Partial<Pick<Page, 'title' | 'content' | 'parentId' | 'order'>>

const pagesCol = (ctx: RepoCtx) => collection(ctx.db, 'users', ctx.uid, 'pages')
const pageRef = (ctx: RepoCtx, id: string) => doc(ctx.db, 'users', ctx.uid, 'pages', id)

/** Fields every page write carries. syncedAt is server time: the delta cursor depends on it. */
const stamp = (now = Date.now()) => ({ updatedAt: now, syncedAt: serverTimestamp() })

export function createPage(ctx: RepoCtx, input: { parentId: string | null; order: number; title?: string }): string {
  const ref = doc(pagesCol(ctx))
  const data = {
    title: (input.title ?? '').slice(0, MAX_TITLE_LENGTH),
    content: '',
    parentId: input.parentId,
    order: input.order,
    deletedAt: null,
    ...stamp(),
  }
  ctx.run(() => setDoc(ref, data))
  return ref.id
}

export function savePage(ctx: RepoCtx, id: string, patch: PagePatch): void {
  // Only the fields given: a retried op must not touch fields it was not asked to write.
  const fields: DocumentData = {}
  for (const [k, v] of Object.entries(patch)) if (v !== undefined) fields[k] = v
  if (typeof fields.title === 'string') fields.title = fields.title.slice(0, MAX_TITLE_LENGTH)
  const ref = pageRef(ctx, id)
  const data = { ...fields, ...stamp() }
  ctx.run(() => setDoc(ref, data, { merge: true }))
}

function commitPatches(ctx: RepoCtx, patches: Array<[string, DocumentData]>): void {
  if (patches.length === 0) return
  // The batch is built inside the op: a committed batch cannot be committed again on Retry.
  ctx.run(() => {
    const batch = writeBatch(ctx.db)
    for (const [id, data] of patches) batch.set(pageRef(ctx, id), data, { merge: true })
    return batch.commit()
  })
}

/** Trashes the page and its live descendants with one shared deletedAt. Already-trashed descendants keep theirs. */
export function trashPage(ctx: RepoCtx, pages: Page[], id: string): void {
  const byId = new Map(pages.map((p) => [p.id, p]))
  // Re-stamping a trashed page would split it from the children trashed with it.
  if ((byId.get(id)?.deletedAt ?? null) !== null) return
  const now = Date.now()
  const ids = [id, ...descendantIds(pages, id).filter((d) => byId.get(d)?.deletedAt === null)]
  commitPatches(ctx, ids.map((d) => [d, { deletedAt: now, ...stamp(now) }]))
}

/** Restores the page and the descendants trashed with it (same deletedAt, reached through restored pages). */
export function restorePage(ctx: RepoCtx, pages: Page[], id: string): void {
  const byId = new Map(pages.map((p) => [p.id, p]))
  const page = byId.get(id)
  if (!page || page.deletedAt === null) return
  const restored = new Set([id])
  // descendantIds lists a parent before its children.
  for (const d of descendantIds(pages, id)) {
    const p = byId.get(d)
    if (p && p.deletedAt === page.deletedAt && p.parentId !== null && restored.has(p.parentId)) restored.add(d)
  }
  const parent = page.parentId === null ? undefined : byId.get(page.parentId)
  const now = Date.now()
  commitPatches(
    ctx,
    [...restored].map((d) => {
      const data: DocumentData = { deletedAt: null, ...stamp(now) }
      if (d === id && parent && parent.deletedAt !== null) data.parentId = null
      return [d, data]
    }),
  )
}

function toPage(snap: QueryDocumentSnapshot): Page {
  const d = snap.data({ serverTimestamps: 'none' })
  return {
    id: snap.id,
    title: typeof d.title === 'string' ? d.title : '',
    content: typeof d.content === 'string' ? d.content : '',
    parentId: typeof d.parentId === 'string' ? d.parentId : null,
    order: typeof d.order === 'number' ? d.order : 0,
    updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : 0,
    syncedAt: d.syncedAt instanceof Timestamp ? d.syncedAt : null,
    deletedAt: typeof d.deletedAt === 'number' ? d.deletedAt : null,
  }
}

/** All pages from the on-device cache only, deleted ones included. Never reads from the server itself. */
export function listenLocalPages(
  ctx: RepoCtx,
  cb: (pages: Page[], hasPendingWrites: boolean) => void,
  onError: (err: Error) => void = (err) => console.error('listenLocalPages failed', err),
): Unsubscribe {
  return onSnapshot(
    pagesCol(ctx),
    { source: 'cache', includeMetadataChanges: true },
    (snap) => cb(snap.docs.map(toPage), snap.metadata.hasPendingWrites),
    onError,
  )
}

/**
 * Pulls pages changed on the server since the cursor into the cache. Renders nothing.
 * onServerSnapshot runs on every snapshot that came from the server, even one with no changes.
 */
export function listenRemoteChanges(
  ctx: RepoCtx,
  cursor: SyncCursor,
  onError: (err: Error) => void = (err) => console.error('listenRemoteChanges failed', err),
  onServerSnapshot: () => void = () => {},
): Unsubscribe {
  const q = query(pagesCol(ctx), where('syncedAt', '>', cursor.get()))
  return onSnapshot(
    q,
    // Without metadata changes, a reconnect that brings no new pages raises no snapshot at all.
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

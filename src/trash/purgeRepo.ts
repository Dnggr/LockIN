import { collection, doc, getDoc, getDocs, query, where, writeBatch, type DocumentReference } from 'firebase/firestore'
import type { RepoCtx } from '../sync/collectionSync'

export const TRASH_DAYS = 30
export const PURGE_CAP = 100
const DAY_MS = 86_400_000

/** Soft-deleting collections. Health days are never trashed. */
const COLLECTIONS = ['pages', 'tasks', 'habits', 'goals', 'quotes', 'templates'] as const
export type TrashKind = (typeof COLLECTIONS)[number]

const col = (ctx: RepoCtx, kind: TrashKind) => collection(ctx.db, 'users', ctx.uid, kind)

/** Deletes in batches under Firestore's 500-write limit. Awaited: this is a network-only action. */
async function deleteRefs(ctx: RepoCtx, refs: DocumentReference[]): Promise<void> {
  for (let i = 0; i < refs.length; i += 400) {
    const batch = writeBatch(ctx.db)
    for (const r of refs.slice(i, i + 400)) batch.delete(r)
    await batch.commit()
  }
}

const isTrashedBefore = (deletedAt: unknown, cutoff: number): boolean => typeof deletedAt === 'number' && deletedAt < cutoff

/** A page's history copies, then the page doc itself last, so a failure never leaves history behind a deleted page. */
async function pageRefs(ctx: RepoCtx, id: string): Promise<DocumentReference[]> {
  const versions = await getDocs(collection(ctx.db, 'users', ctx.uid, 'pages', id, 'versions'))
  return [...versions.docs.map((d) => d.ref), doc(ctx.db, 'users', ctx.uid, 'pages', id)]
}

/**
 * Permanently deletes items trashed more than 30 days before `now`, at most `cap` documents
 * (a page's versions count). Live docs (deletedAt null) are never matched. Returns the number deleted.
 */
export async function purgeExpired(ctx: RepoCtx, now: number, cap = PURGE_CAP): Promise<number> {
  const cutoff = now - TRASH_DAYS * DAY_MS
  let deleted = 0
  for (const kind of COLLECTIONS) {
    if (deleted >= cap) break
    const snap = await getDocs(query(col(ctx, kind), where('deletedAt', '<', cutoff)))
    for (const d of snap.docs) {
      // Re-checked on the data: the query alone must never be the only guard for a permanent delete.
      if (!isTrashedBefore(d.get('deletedAt'), cutoff)) continue
      const refs = kind === 'pages' ? await pageRefs(ctx, d.id) : [d.ref]
      if (deleted + refs.length > cap) continue
      await deleteRefs(ctx, refs)
      deleted += refs.length
      if (deleted >= cap) break
    }
  }
  return deleted
}

/**
 * Permanently deletes one trashed item. A live item (deletedAt not a number) is refused.
 * A page also takes its trashed descendants that share its deletedAt, and every history copy.
 */
export async function deleteForever(ctx: RepoCtx, kind: TrashKind, id: string): Promise<void> {
  const ref = doc(col(ctx, kind), id)
  const snap = await getDoc(ref)
  if (!snap.exists()) return
  const deletedAt: unknown = snap.get('deletedAt')
  if (typeof deletedAt !== 'number') return
  if (kind !== 'pages') return deleteRefs(ctx, [ref])

  const sameBatch = await getDocs(query(col(ctx, 'pages'), where('deletedAt', '==', deletedAt)))
  const children = new Map<string, string[]>()
  for (const d of sameBatch.docs) {
    const parent = d.get('parentId') as string | null
    if (parent) children.set(parent, [...(children.get(parent) ?? []), d.id])
  }
  const ids = [id]
  for (let i = 0; i < ids.length; i++) ids.push(...(children.get(ids[i]) ?? []))
  const refs: DocumentReference[] = []
  for (const pid of ids) refs.push(...(await pageRefs(ctx, pid)))
  await deleteRefs(ctx, refs)
}

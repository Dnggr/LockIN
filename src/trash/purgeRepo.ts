import { collection, doc, getDoc, getDocs, query, serverTimestamp, Timestamp, where, type QueryDocumentSnapshot, writeBatch, type DocumentReference } from 'firebase/firestore'
import { imageIds } from '../notes/imageData'
import { isLocalMode } from '../firebase/mode'
import { readAuthority, settled } from '../sync/authority'
import type { RepoCtx } from '../sync/collectionSync'

export const TRASH_DAYS = 30
export const PURGE_CAP = 100
const DAY_MS = 86_400_000

/** Soft-deleting collections. Health days are never trashed. */
const TRASH_KINDS = ['pages', 'tasks', 'events', 'habits', 'goals', 'quotes', 'templates'] as const
export type TrashKind = (typeof TRASH_KINDS)[number]
/** What the purge covers: the Trash kinds plus OJT logs and entries (no Trash screen for those). */
export const PURGE_COLLECTIONS = [...TRASH_KINDS, 'hoursLogs', 'hoursEntries'] as const

const col = (ctx: RepoCtx, kind: string) => collection(ctx.db, 'users', ctx.uid, kind)

/** A doc to remove: history copies are hard-deleted, the main doc becomes a tombstone. */
interface Removal { ref: DocumentReference; tombstone: boolean }

/**
 * Awaited (network-only action), in batches under Firestore's 500-write limit, in list order so a
 * page's versions go before its tombstone. The tombstone REPLACES the doc (no merge): content, title and
 * deletedAt are gone, so the purge query never matches it again. Its new syncedAt is what tells other
 * devices (they only see docs with syncedAt past their cursor); a hard delete would never reach them.
 */
async function remove(ctx: RepoCtx, items: Removal[], now: number): Promise<void> {
  for (let i = 0; i < items.length; i += 400) {
    const batch = writeBatch(ctx.db)
    for (const { ref, tombstone } of items.slice(i, i + 400)) {
      if (tombstone) batch.set(ref, { purgedAt: now, updatedAt: now, syncedAt: serverTimestamp() })
      else batch.delete(ref)
    }
    await settled(ctx.db, batch.commit())
  }
}

/**
 * Expired only if BOTH the client deletedAt and the server syncedAt are older than the cutoff: the server
 * time cannot be skewed by the trashing device's clock. A doc with no server syncedAt yet is not expired.
 * Without an account there is no server time and no other device: this device's own clock decides.
 */
function isExpired(d: QueryDocumentSnapshot, cutoff: number): boolean {
  const deletedAt: unknown = d.get('deletedAt')
  const syncedAt: unknown = d.get('syncedAt', { serverTimestamps: 'none' })
  if (typeof deletedAt !== 'number' || deletedAt >= cutoff) return false
  return isLocalMode() || (syncedAt instanceof Timestamp && syncedAt.toMillis() < cutoff)
}

/** Pictures only these notes use, so nothing else shows them any more. `own` is the content of the notes being removed. */
async function imageRefs(ctx: RepoCtx, pageIds: string[], own: unknown[]): Promise<Removal[]> {
  const ids = new Set(own.flatMap(imageIds))
  if (ids.size === 0) return []
  // Copied into another note, or into a template: it stays.
  for (const kind of ['pages', 'templates']) {
    const snap = await readAuthority(col(ctx, kind))
    for (const d of snap.docs) if (kind !== 'pages' || !pageIds.includes(d.id)) for (const id of imageIds(d.get('content'))) ids.delete(id)
  }
  return [...ids].map((id) => ({ ref: doc(col(ctx, 'images'), id), tombstone: false }))
}

/** Adds the text of its history to `contents`. A page's history copies, then the page doc itself last, so a failure never leaves history behind a deleted page. */
async function pageRefs(ctx: RepoCtx, id: string, contents: unknown[]): Promise<Removal[]> {
  const versions = await readAuthority(collection(ctx.db, 'users', ctx.uid, 'pages', id, 'versions'))
  contents.push(...versions.docs.map((d) => d.get('content')))
  return [...versions.docs.map((d) => ({ ref: d.ref, tombstone: false })), { ref: doc(ctx.db, 'users', ctx.uid, 'pages', id), tombstone: true }]
}

/**
 * A purged OJT log takes its entries with it, so none lives on as an orphan. The entries are read ONCE; the
 * rules only let a tombstone replace a trashed doc, so the live ones are first trashed with the log's deletedAt
 * (a failure here leaves them trashed, and the normal purge takes them later). Returns the refs of that one read.
 */
async function trashLogEntries(ctx: RepoCtx, logId: string, deletedAt: number, room: number): Promise<{ take: DocumentReference[]; total: number }> {
  const snap = await readAuthority(query(col(ctx, 'hoursEntries'), where('logId', '==', logId)))
  // Only the chunk this run will tombstone is trashed; the rest stay as they are for a later run.
  const chunk = snap.docs.slice(0, room)
  const live = chunk.filter((d) => typeof d.get('deletedAt') !== 'number')
  for (let i = 0; i < live.length; i += 400) {
    const batch = writeBatch(ctx.db)
    for (const d of live.slice(i, i + 400)) batch.set(d.ref, { deletedAt, updatedAt: Date.now(), syncedAt: serverTimestamp() }, { merge: true })
    await settled(ctx.db, batch.commit())
  }
  return { take: chunk.map((d) => d.ref), total: snap.docs.length }
}

/**
 * Permanently deletes items trashed more than 30 days before `now`, at most `cap` documents
 * (a page's versions count). Main docs become tombstones, see remove(). Live docs (deletedAt null) are never matched. Returns the number deleted.
 */
export async function purgeExpired(ctx: RepoCtx, now: number, cap = PURGE_CAP): Promise<number> {
  const cutoff = now - TRASH_DAYS * DAY_MS
  let deleted = 0
  for (const kind of PURGE_COLLECTIONS) {
    if (deleted >= cap) break
    const snap = await readAuthority(query(col(ctx, kind), where('deletedAt', '<', cutoff)))
    for (const d of snap.docs) {
      // Re-checked on the data: the query alone must never be the only guard for a permanent delete.
      if (!isExpired(d, cutoff)) continue
      if (kind === 'hoursLogs') {
        // A big log goes in chunks: its entries first (up to the room left), the log itself only once none remain.
        const room = cap - deleted
        const { take, total } = await trashLogEntries(ctx, d.id, d.get('deletedAt') as number, room)
        const refs: Removal[] = take.map((ref) => ({ ref, tombstone: true }))
        if (take.length === total && refs.length < room) refs.push({ ref: d.ref, tombstone: true })
        if (refs.length === 0) continue
        await remove(ctx, refs, now)
        deleted += refs.length
        if (deleted >= cap) break
        continue
      }
      const contents: unknown[] = [d.get('content')]
      const refs: Removal[] = kind === 'pages' ? await pageRefs(ctx, d.id, contents) : [{ ref: d.ref, tombstone: true }]
      if (deleted + refs.length > cap) continue
      // Not counted: a note with more pictures than the cap would never go.
      const images = kind === 'pages' ? await imageRefs(ctx, [d.id], contents) : []
      await remove(ctx, [...images, ...refs], now)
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
  if (kind !== 'pages') return remove(ctx, [{ ref, tombstone: true }], Date.now())

  const sameBatch = await getDocs(query(col(ctx, 'pages'), where('deletedAt', '==', deletedAt)))
  const children = new Map<string, string[]>()
  for (const d of sameBatch.docs) {
    const parent = d.get('parentId') as string | null
    if (parent) children.set(parent, [...(children.get(parent) ?? []), d.id])
  }
  const ids = [id]
  for (let i = 0; i < ids.length; i++) ids.push(...(children.get(ids[i]) ?? []))
  const refs: Removal[] = []
  const contents: unknown[] = sameBatch.docs.filter((d) => ids.includes(d.id)).map((d) => d.get('content'))
  for (const pid of ids) refs.push(...(await pageRefs(ctx, pid, contents)))
  await remove(ctx, [...(await imageRefs(ctx, ids, contents)), ...refs], Date.now())
}

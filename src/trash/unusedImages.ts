import { collection, query, where, waitForPendingWrites, writeBatch, type DocumentReference } from 'firebase/firestore'
import { isLocalMode } from '../firebase/mode'
import { readAuthority, settled } from '../sync/authority'
import type { RepoCtx } from '../sync/collectionSync'
import { flushAll } from '../sync/index'

/** Younger ones stay: a device that has been offline may hold a note that shows one, not sent yet. */
export const MIN_AGE_DAYS = 30
const DAY_MS = 86_400_000

export interface UnusedImage { ref: DocumentReference; bytes: number }

/** What was typed last must be where the search looks. Rejects when the server does not take it in time. */
async function sendEdits(ctx: RepoCtx): Promise<void> {
  flushAll()
  if (isLocalMode()) return
  let timer: ReturnType<typeof setTimeout>
  const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('pending writes timed out')), 20_000) })
  await Promise.race([waitForPendingWrites(ctx.db), limit]).finally(() => clearTimeout(timer))
}

/**
 * Pictures that no note, note in Trash, template or history copy names. Any mention of the id counts, also in content
 * that cannot be read: keeping one too many is harmless. Any failed read rejects, so nothing is ever judged on a part.
 */
export async function findUnusedImages(ctx: RepoCtx, now = Date.now()): Promise<UnusedImage[]> {
  await sendEdits(ctx)
  const col = (kind: string) => collection(ctx.db, 'users', ctx.uid, kind)
  const images = await readAuthority(query(col('images'), where('createdAt', '<', now - MIN_AGE_DAYS * DAY_MS)))
  const left = new Map<string, UnusedImage>()
  for (const d of images.docs) left.set(d.id, { ref: d.ref, bytes: Math.round(String(d.get('data') ?? '').length * 0.75) })
  const keepNamed = (content: unknown) => {
    if (typeof content !== 'string' || !content.includes('noteImage')) return
    for (const id of left.keys()) if (content.includes(id)) left.delete(id)
  }
  if (left.size === 0) return []
  for (const t of (await readAuthority(col('templates'))).docs) keepNamed(t.get('content'))
  const pages = (await readAuthority(col('pages'))).docs
  for (const p of pages) keepNamed(p.get('content'))
  // History last, a few notes at a time: it is the most to read, and often nothing is left to look for.
  const live = pages.filter((p) => typeof p.get('purgedAt') !== 'number')
  for (let i = 0; i < live.length && left.size > 0; i += 10) {
    const some = await Promise.all(live.slice(i, i + 10).map((p) => readAuthority(collection(p.ref, 'versions'))))
    for (const versions of some) for (const v of versions.docs) keepNamed(v.get('content'))
  }
  return [...left.values()]
}

/** Deletes those of `found` that are still unused: one may have been put back since. Returns how many. */
export async function removeUnusedImages(ctx: RepoCtx, found: UnusedImage[], now = Date.now()): Promise<number> {
  const agreed = new Set(found.map((f) => f.ref.id))
  const refs = (await findUnusedImages(ctx, now)).map((f) => f.ref).filter((r) => agreed.has(r.id))
  for (let i = 0; i < refs.length; i += 400) {
    const batch = writeBatch(ctx.db)
    for (const ref of refs.slice(i, i + 400)) batch.delete(ref)
    await settled(ctx.db, batch.commit())
  }
  return refs.length
}

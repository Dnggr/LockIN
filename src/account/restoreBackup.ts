import { collection, doc, serverTimestamp, Timestamp, writeBatch } from 'firebase/firestore'
import { MAX_VERSIONS } from '../notes/versionsRepo'
import { isLocalMode } from '../firebase/mode'
import { readAuthority } from '../sync/authority'
import type { RepoCtx } from '../sync/collectionSync'
import { isOnline } from '../sync/index'
import { commit, MAX_DOC_BYTES, sizeOf, toBatches, type Write } from './batches'
import { EXPORT_COLLECTIONS } from './exportData'
import { isItem } from './readImport'
import { ImportError, type BackupData, type RestoreResult } from './importTypes'

/** The collections as the server has them now. Never the cache: one that lags would make newer items look missing. */
async function currentState(ctx: RepoCtx, kind: string): Promise<Map<string, 'live' | 'trash' | 'gone'>> {
  const snap = await readAuthority(collection(ctx.db, 'users', ctx.uid, kind))
  return new Map(
    snap.docs.map((d) => [
      d.id,
      typeof d.get('purgedAt') === 'number' ? 'gone' : typeof d.get('deletedAt') === 'number' ? 'trash' : 'live',
    ]),
  )
}

/** The time a history copy reached the server, which is what history is sorted by. */
function versionTime(v: Record<string, unknown>): Timestamp {
  const synced = typeof v.syncedAt === 'string' ? Date.parse(v.syncedAt) : NaN
  const saved = typeof v.savedAt === 'number' ? v.savedAt : 0
  const ms = Number.isFinite(synced) ? synced : saved
  // Outside the years 1 to 9999 Timestamp throws.
  return Timestamp.fromMillis(Math.min(Math.max(ms, 0), Date.now()))
}

function versionWrites(ctx: RepoCtx, pageId: string, versions: unknown): Write[] {
  if (!Array.isArray(versions)) return []
  return versions
    .filter(isItem)
    .filter((v) => typeof v.content === 'string')
    .slice(0, MAX_VERSIONS * 2)
    .map((v) => {
      const data = { content: v.content, savedAt: Number(v.savedAt) || 0, deviceName: String(v.deviceName ?? ''), syncedAt: versionTime(v) }
      return { ref: doc(ctx.db, 'users', ctx.uid, 'pages', pageId, 'versions', v.id), data, bytes: sizeOf(data) }
    })
    .filter((w) => w.bytes <= MAX_DOC_BYTES && isWritable(ctx, w))
}

/** Asks Firestore itself, on a batch that is thrown away: one item it refuses must not take down the others. */
function isWritable(ctx: RepoCtx, w: Write): boolean {
  try {
    writeBatch(ctx.db).set(w.ref, w.data)
    return true
  } catch {
    return false
  }
}

/** The server will not take this write, however often it is tried. */
const isRefusal = (err: unknown) => ['invalid-argument', 'permission-denied', 'out-of-range'].includes((err as { code?: string }).code ?? '')

/**
 * Adds what the account does not have. Nothing it has is touched, so this can run again after a failure
 * and only finishes the rest. Commits are awaited one by one: a big backup never sits in memory twice.
 */
export async function restoreBackup(
  ctx: RepoCtx,
  data: BackupData,
  onProgress: (done: number, total: number) => void = () => {},
): Promise<RestoreResult> {
  if (!isOnline() && !isLocalMode()) throw new ImportError('offline')
  const result: RestoreResult = { added: { notes: 0, tasks: 0, other: 0 }, existing: 0, inTrash: 0, failed: 0 }
  const writes: Write[] = []
  /** Only the items: a history copy is not counted on its own. */
  const groupOf = new Map<Write, keyof RestoreResult['added']>()

  for (const kind of EXPORT_COLLECTIONS) {
    const items = data[kind] ?? []
    if (items.length === 0) continue
    let state: Awaited<ReturnType<typeof currentState>>
    try {
      state = await currentState(ctx, kind)
    } catch (err) {
      if ((err as { code?: string }).code === 'unavailable') throw new ImportError('offline')
      throw err
    }
    for (const { id, versions, syncedAt: _s, ...fields } of items) {
      const now = state.get(id)
      if (now === 'live' || now === 'trash') {
        result.existing++
        if (now === 'trash') result.inTrash++
        continue
      }
      // A new server time is what tells the other devices, as for every write.
      const write: Write = { ref: doc(ctx.db, 'users', ctx.uid, kind, id), data: { ...fields, syncedAt: serverTimestamp() }, bytes: sizeOf(fields) }
      // Only what Firestore cannot hold: a note a little over the app's own limit was in the account, so it goes back.
      if (write.bytes > MAX_DOC_BYTES || !isWritable(ctx, write)) {
        result.failed++
        continue
      }
      // History first: a page that is there has its history, whatever stops the restore in between.
      if (kind === 'pages') writes.push(...versionWrites(ctx, id, versions))
      writes.push(write)
      groupOf.set(write, kind === 'pages' ? 'notes' : kind === 'tasks' ? 'tasks' : 'other')
    }
  }

  let done = 0
  const total = groupOf.size
  onProgress(done, total)
  const count = (w: Write, ok: boolean) => {
    const group = groupOf.get(w)
    if (!group) return
    if (ok) result.added[group]++
    else result.failed++
    done++
  }
  for (const batch of toBatches(writes)) {
    try {
      await commit(ctx.db, batch)
      for (const w of batch) count(w, true)
    } catch (err) {
      if (!isRefusal(err)) throw err
      // A commit is all or nothing: one item the server refuses would hold back the others on every try.
      let refused = 0
      for (const w of batch) {
        const ok = await commit(ctx.db, [w]).then(() => true, (e: unknown) => {
          if (!isRefusal(e)) throw e
          return false
        })
        if (!ok) refused++
        count(w, ok)
      }
      // All of them: the account or the server is the problem, not the items.
      if (refused === batch.length && batch.length > 1) throw err
    }
    onProgress(done, total)
  }
  return result
}

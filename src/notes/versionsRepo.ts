import { collection, deleteDoc, doc, getDocs, serverTimestamp, setDoc, Timestamp, type QueryDocumentSnapshot } from 'firebase/firestore'
import type { RepoCtx } from './pagesRepo'

export interface Version { id: string; content: string; savedAt: number; deviceName: string }
export const MAX_VERSIONS = 10

const versionsCol = (ctx: RepoCtx, pageId: string) => collection(ctx.db, 'users', ctx.uid, 'pages', pageId, 'versions')

/**
 * Newest first by server time, so a device with a wrong clock cannot push its copies to the bottom.
 * Copies still pending (syncedAt not yet set by the server) count as newest. Ties: savedAt desc.
 */
function newestFirst(docs: QueryDocumentSnapshot[]): QueryDocumentSnapshot[] {
  const key = (d: QueryDocumentSnapshot) => {
    const t: unknown = d.get('syncedAt', { serverTimestamps: 'none' })
    return { synced: t instanceof Timestamp ? t.toMillis() : Infinity, saved: Number(d.get('savedAt') ?? 0) }
  }
  return docs
    .map((d) => ({ d, k: key(d) }))
    .sort((a, b) => (a.k.synced === b.k.synced ? b.k.saved - a.k.saved : b.k.synced > a.k.synced ? 1 : -1))
    .map((x) => x.d)
}

/** Adds a history copy (auto-ID, so devices never overwrite each other's) and prunes to the newest MAX_VERSIONS. */
export function saveVersion(ctx: RepoCtx, pageId: string, content: string, deviceName: string): void {
  const col = versionsCol(ctx, pageId)
  // The ID is fixed outside the op so a retried op rewrites the same copy instead of adding another.
  const ref = doc(col)
  const data = { content, savedAt: Date.now(), deviceName, syncedAt: serverTimestamp() }
  ctx.run(() => setDoc(ref, data))
  ctx.run(async () => {
    const snap = await getDocs(col)
    const stale = newestFirst(snap.docs).slice(MAX_VERSIONS).filter((d) => d.id !== ref.id)
    // Each delete is its own op: run() then waits for it (it starts after this op's wait began)
    // and a failed delete is retried alone.
    for (const d of stale) ctx.run(() => deleteDoc(d.ref))
  })
}

/** Newest first. */
export async function listVersions(ctx: RepoCtx, pageId: string): Promise<Version[]> {
  const snap = await getDocs(versionsCol(ctx, pageId))
  return newestFirst(snap.docs)
    .slice(0, MAX_VERSIONS)
    .map((d) => {
      const v = d.data({ serverTimestamps: 'none' })
      return { id: d.id, content: String(v.content ?? ''), savedAt: Number(v.savedAt ?? 0), deviceName: String(v.deviceName ?? '') }
    })
}

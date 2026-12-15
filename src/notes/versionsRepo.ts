import { collection, deleteDoc, doc, getDocs, limit, orderBy, query, setDoc } from 'firebase/firestore'
import type { RepoCtx } from './pagesRepo'

export interface Version { id: string; content: string; savedAt: number; deviceName: string }
export const MAX_VERSIONS = 10

const versionsCol = (ctx: RepoCtx, pageId: string) => collection(ctx.db, 'users', ctx.uid, 'pages', pageId, 'versions')

/** Adds a history copy (auto-ID, so devices never overwrite each other's) and prunes to the newest MAX_VERSIONS. */
export function saveVersion(ctx: RepoCtx, pageId: string, content: string, deviceName: string): void {
  const col = versionsCol(ctx, pageId)
  // The ID is fixed outside the op so a retried op rewrites the same copy instead of adding another.
  const ref = doc(col)
  const data = { content, savedAt: Date.now(), deviceName }
  ctx.run(() => setDoc(ref, data))
  ctx.run(async () => {
    const snap = await getDocs(query(col, orderBy('savedAt', 'desc')))
    await Promise.all(snap.docs.slice(MAX_VERSIONS).map((d) => deleteDoc(d.ref)))
  })
}

/** Newest first. */
export async function listVersions(ctx: RepoCtx, pageId: string): Promise<Version[]> {
  const snap = await getDocs(query(versionsCol(ctx, pageId), orderBy('savedAt', 'desc'), limit(MAX_VERSIONS)))
  return snap.docs.map((d) => {
    const v = d.data()
    return { id: d.id, content: String(v.content ?? ''), savedAt: Number(v.savedAt ?? 0), deviceName: String(v.deviceName ?? '') }
  })
}

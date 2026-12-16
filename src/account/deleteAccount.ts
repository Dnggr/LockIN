import { collection, getDocs, writeBatch, type DocumentReference } from 'firebase/firestore'
import type { RepoCtx } from '../sync/collectionSync'
import { EXPORT_COLLECTIONS } from './exportData'

export const RECENT_LOGIN_MS = 5 * 60_000
const BATCH = 400

export interface DeleteDeps {
  ctx: RepoCtx
  online: () => boolean
  /** When the user last signed in, in ms. */
  authTime: () => Promise<number>
  deleteUser: () => Promise<void>
  signOut: () => Promise<void>
  now?: number
}

/**
 * Awaited (network-only). Checks come first and change nothing: offline, or a login older than 5 minutes
 * (or an unreadable one). Then every document goes, page versions before their page, then the Auth
 * user, then the local data. If deleteUser fails the data is already gone; the empty account can be
 * deleted on the next try.
 */
export async function deleteAccount(deps: DeleteDeps): Promise<'done' | 'offline' | 'relogin'> {
  if (!deps.online()) return 'offline'
  let authTime: number
  try {
    authTime = await deps.authTime()
  } catch {
    return 'relogin'
  }
  if (!Number.isFinite(authTime) || (deps.now ?? Date.now()) - authTime > RECENT_LOGIN_MS) return 'relogin'

  const { ctx } = deps
  const refs: DocumentReference[] = []
  for (const kind of EXPORT_COLLECTIONS) {
    const snap = await getDocs(collection(ctx.db, 'users', ctx.uid, kind))
    if (kind === 'pages') {
      for (const d of snap.docs) {
        const versions = await getDocs(collection(ctx.db, 'users', ctx.uid, 'pages', d.id, 'versions'))
        refs.push(...versions.docs.map((v) => v.ref))
      }
    }
    refs.push(...snap.docs.map((d) => d.ref))
  }
  for (let i = 0; i < refs.length; i += BATCH) {
    const batch = writeBatch(ctx.db)
    for (const ref of refs.slice(i, i + BATCH)) batch.delete(ref)
    await batch.commit()
  }

  try {
    await deps.deleteUser()
  } catch {
    return 'relogin'
  }
  await deps.signOut()
  return 'done'
}

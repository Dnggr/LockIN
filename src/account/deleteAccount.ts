import { collection, getDocsFromServer, writeBatch, type DocumentReference } from 'firebase/firestore'
import type { RepoCtx } from '../sync/collectionSync'
import { EXPORT_COLLECTIONS, inChunks } from './exportData'

export const RECENT_LOGIN_MS = 5 * 60_000
const BATCH = 400
const ROUNDS = 5
const COMMIT_TIMEOUT_MS = 20_000

export interface DeleteDeps {
  ctx: RepoCtx
  online: () => boolean
  /** When the user last signed in, in ms. */
  authTime: () => Promise<number>
  /** Flushes pending edits and waits (with a timeout) until they reached the server, so none is left to re-create a doc. */
  prepare?: () => Promise<void>
  deleteUser: () => Promise<void>
  signOut: () => Promise<void>
  now?: number
  commitTimeoutMs?: number
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), ms)
  })
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer))
}

/** Every document in the account, read from the server (never the cache): page versions before their page. */
async function listAll(ctx: RepoCtx): Promise<DocumentReference[]> {
  const refs: DocumentReference[] = []
  for (const kind of EXPORT_COLLECTIONS) {
    const snap = await getDocsFromServer(collection(ctx.db, 'users', ctx.uid, kind))
    if (kind === 'pages') {
      const lists = await inChunks(snap.docs, (d) => getDocsFromServer(collection(ctx.db, 'users', ctx.uid, 'pages', d.id, 'versions')))
      for (const versions of lists) refs.push(...versions.docs.map((v) => v.ref))
    }
    refs.push(...snap.docs.map((d) => d.ref))
  }
  return refs
}

/**
 * Awaited (network-only). Checks come first and change nothing: offline, or a login older than 5 minutes
 * (or an unreadable one). Listing reads from the server, so an unreachable server fails ('failed')
 * before anything is deleted. Then rounds of list, delete in batches, until a list comes back empty
 * (a doc written meanwhile is caught); only then the Auth user, then the local data. If deleteUser
 * fails the data is already gone; the empty account can be deleted on the next try.
 */
export async function deleteAccount(deps: DeleteDeps): Promise<'done' | 'offline' | 'relogin' | 'failed'> {
  if (!deps.online()) return 'offline'
  let authTime: number
  try {
    authTime = await deps.authTime()
  } catch {
    return 'relogin'
  }
  if (!Number.isFinite(authTime) || (deps.now ?? Date.now()) - authTime > RECENT_LOGIN_MS) return 'relogin'

  const { ctx } = deps
  const commitMs = deps.commitTimeoutMs ?? COMMIT_TIMEOUT_MS
  try {
    await deps.prepare?.()
    let empty = false
    for (let round = 0; round < ROUNDS && !empty; round++) {
      const refs = await listAll(ctx)
      if (refs.length === 0) empty = true
      for (let i = 0; i < refs.length; i += BATCH) {
        const batch = writeBatch(ctx.db)
        for (const ref of refs.slice(i, i + BATCH)) batch.delete(ref)
        await withTimeout(batch.commit(), commitMs)
      }
    }
    if (!empty) return 'failed'
  } catch (err) {
    console.error('Delete account failed', err)
    return 'failed'
  }

  try {
    await deps.deleteUser()
  } catch (err) {
    if ((err as { code?: string } | null)?.code === 'auth/requires-recent-login') return 'relogin'
    console.error('Delete user failed', err)
    return 'failed'
  }
  await deps.signOut()
  return 'done'
}

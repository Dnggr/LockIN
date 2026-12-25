import { AsyncZipDeflate, strToU8, Zip, ZipDeflate } from 'fflate'
import { collection, getDocs, Timestamp, type DocumentData } from 'firebase/firestore'
import type { Page } from '../notes/pageModel'
import type { RepoCtx } from '../sync/collectionSync'
import { notePaths, toMarkdown } from './markdown'

/** Runs `fn` over `items` ten at a time, results in order. */
export async function inChunks<T, R>(items: T[], fn: (item: T) => Promise<R>, size = 10): Promise<R[]> {
  const out: R[] = []
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))))
  return out
}

/** Every collection under users/{uid}. `pages` also carries its `versions` subcollection. */
export const EXPORT_COLLECTIONS = [
  'pages', 'tasks', 'focusSessions', 'health', 'habits', 'goals', 'quotes', 'templates', 'hoursLogs', 'hoursEntries', 'settings',
] as const

type Item = { id: string } & Record<string, unknown>

/** Firestore Timestamps become ISO strings, recursively. */
function plain(v: unknown): unknown {
  if (v instanceof Timestamp) return v.toDate().toISOString()
  if (Array.isArray(v)) return v.map(plain)
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]))
  return v
}

/** Reads one collection. Tombstones of purged items (numeric purgedAt) are not data and are skipped. */
async function readAll(ctx: RepoCtx, ...path: string[]): Promise<Item[]> {
  const snap = await getDocs(collection(ctx.db, 'users', ctx.uid, ...(path as [string])))
  return snap.docs
    .filter((d) => typeof d.get('purgedAt') !== 'number')
    .map((d) => ({ id: d.id, ...(plain(d.data({ serverTimestamps: 'estimate' }) as DocumentData) as object) }))
}

/** Everything the user has, as it goes into data.json: plain values, tombstones and orphans left out. */
export async function collectData(ctx: RepoCtx): Promise<Record<string, Item[]>> {
  const data: Record<string, Item[]> = {}
  for (const kind of EXPORT_COLLECTIONS) data[kind] = await readAll(ctx, kind)
  await inChunks(data.pages, async (page) => void (page.versions = await readAll(ctx, 'pages', page.id as string, 'versions')))

  // An entry whose log is gone (purged) is an orphan, not data.
  const logIds = new Set(data.hoursLogs.map((l) => l.id))
  data.hoursEntries = data.hoursEntries.filter((e) => typeof e.logId === 'string' && logIds.has(e.logId))
  return data
}

/** The whole account as one zip: data.json plus a Markdown file per live note. Works offline (cache). */
export async function buildExport(ctx: RepoCtx): Promise<Uint8Array> {
  const data = await collectData(ctx)

  // Fields coerced as the app's own reader does: one malformed page must not fail the whole export.
  const pages: Page[] = data.pages.map((d) => ({
    id: d.id as string,
    title: typeof d.title === 'string' ? d.title : '',
    content: typeof d.content === 'string' ? d.content : '',
    parentId: typeof d.parentId === 'string' ? d.parentId : null,
    order: typeof d.order === 'number' ? d.order : 0,
    updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : 0,
    syncedAt: null,
    deletedAt: typeof d.deletedAt === 'number' ? d.deletedAt : null,
    pinned: d.pinned === true,
  }))
  const tasksDone = new Map<string, boolean>()
  for (const t of data.tasks) if (typeof t.deletedAt !== 'number') tasksDone.set(t.id as string, t.status === 'done')
  const files: Record<string, Uint8Array> = { 'data.json': strToU8(JSON.stringify(data, null, 2)) }
  const byId = new Map(pages.map((p) => [p.id, p]))
  // A link to a note that is trashed or gone has no title to write.
  const titleOf = (id: string) => {
    const p = byId.get(id)
    return p && p.deletedAt === null ? p.title || 'Untitled' : null
  }
  for (const [id, path] of notePaths(pages)) {
    files[path] = strToU8(toMarkdown(byId.get(id)?.content ?? '', tasksDone, titleOf))
  }
  return zipYielding(files)
}

/** Files at or above this size deflate in a worker; fflate's own async `zip` does so only from 160 KB. */
const WORKER_BYTES = 160_000
/** Small files deflate on the main thread, so hand the event loop back every this many of them. */
const YIELD_EVERY = 10

/**
 * Zips with the streaming API so the window can paint between files: small files deflate on the main thread
 * (at most YIELD_EVERY between yields), large ones in a worker.
 */
function zipYielding(files: Record<string, Uint8Array>): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = []
    const zip = new Zip((err, chunk, final) => {
      if (err) return reject(err)
      chunks.push(chunk)
      if (!final) return
      const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0))
      let at = 0
      for (const c of chunks) { out.set(c, at); at += c.length }
      resolve(out)
    })
    void (async () => {
      let n = 0
      for (const [name, data] of Object.entries(files)) {
        const file = data.length >= WORKER_BYTES ? new AsyncZipDeflate(name) : new ZipDeflate(name)
        zip.add(file)
        file.push(data, true)
        if (++n % YIELD_EVERY === 0) await new Promise((r) => setTimeout(r, 0))
      }
      zip.end()
    })().catch(reject)
  })
}

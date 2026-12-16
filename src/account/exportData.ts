import { strToU8, zipSync } from 'fflate'
import { collection, getDocs, Timestamp, type DocumentData } from 'firebase/firestore'
import type { Page } from '../notes/pageModel'
import type { RepoCtx } from '../sync/collectionSync'
import { notePaths, toMarkdown } from './markdown'

/** Every collection under users/{uid}. `pages` also carries its `versions` subcollection. */
/** Runs `fn` over `items` ten at a time, results in order. */
export async function inChunks<T, R>(items: T[], fn: (item: T) => Promise<R>, size = 10): Promise<R[]> {
  const out: R[] = []
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))))
  return out
}

export const EXPORT_COLLECTIONS = [
  'pages', 'tasks', 'focusSessions', 'health', 'habits', 'goals', 'quotes', 'templates', 'hoursLogs', 'hoursEntries', 'settings',
] as const

/** Firestore Timestamps become ISO strings, recursively. */
function plain(v: unknown): unknown {
  if (v instanceof Timestamp) return v.toDate().toISOString()
  if (Array.isArray(v)) return v.map(plain)
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]))
  return v
}

/** Reads one collection. Tombstones of purged items (numeric purgedAt) are not data and are skipped. */
async function readAll(ctx: RepoCtx, ...path: string[]): Promise<Record<string, unknown>[]> {
  const snap = await getDocs(collection(ctx.db, 'users', ctx.uid, ...(path as [string])))
  return snap.docs
    .filter((d) => typeof d.get('purgedAt') !== 'number')
    .map((d) => ({ id: d.id, ...(plain(d.data({ serverTimestamps: 'estimate' }) as DocumentData) as object) }))
}

/** The whole account as one zip: data.json plus a Markdown file per live note. Works offline (cache). */
export async function buildExport(ctx: RepoCtx): Promise<Uint8Array> {
  const data: Record<string, Record<string, unknown>[]> = {}
  for (const kind of EXPORT_COLLECTIONS) data[kind] = await readAll(ctx, kind)
  await inChunks(data.pages, async (page) => void (page.versions = await readAll(ctx, 'pages', page.id as string, 'versions')))

  const pages = data.pages as unknown as Page[]
  const files: Record<string, Uint8Array> = { 'data.json': strToU8(JSON.stringify(data, null, 2)) }
  for (const [id, path] of notePaths(pages)) {
    const page = pages.find((p) => p.id === id)
    files[path] = strToU8(toMarkdown(typeof page?.content === 'string' ? page.content : ''))
  }
  return zipSync(files)
}

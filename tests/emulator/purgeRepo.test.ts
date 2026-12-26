// @vitest-environment node
import { collection, doc, getDoc, getDocs, serverTimestamp, setDoc, Timestamp, writeBatch } from 'firebase/firestore'
import { afterAll, describe, expect, it } from 'vitest'
import { listenLocalPages, restorePage } from '../../src/notes/pagesRepo'
import { startCollectionSync } from '../../src/sync/collectionSync'
import { deleteForever, purgeExpired } from '../../src/trash/purgeRepo'
import { closeAllDevices, memoryStorage, openDevice, uniqueEmail, waitFor, type Device } from './helpers'

afterAll(async () => {
  await closeAllDevices()
})

const ALL = ['pages', 'tasks', 'habits', 'goals', 'quotes', 'templates', 'hoursLogs', 'hoursEntries']
const DAY = 86_400_000
const NOW = Date.UTC(2026, 11, 16)
const ago = (days: number) => NOW - days * DAY

const seed = (d: Device, kind: string, id: string, deletedAt: number | string | null, extra: object = {}) =>
  // syncedAt (server time in real life) defaults to the trash time; the purge needs both to be old.
  setDoc(doc(d.db, 'users', d.uid, kind, id), { title: id, name: id, deletedAt, syncedAt: Timestamp.fromMillis(typeof deletedAt === 'number' ? deletedAt : NOW), ...extra })
const seedVersion = (d: Device, pageId: string, id: string) =>
  setDoc(doc(d.db, 'users', d.uid, 'pages', pageId, 'versions', id), { content: id, savedAt: 1 })
const snapOf = (d: Device, path: string[]) => getDoc(doc(d.db, 'users', d.uid, ...(path as [string, ...string[]])))
/** Hard-deleted or tombstoned: the content is gone either way. */
const exists = async (d: Device, path: string[]) => {
  const s = await snapOf(d, path)
  return s.exists() && typeof s.get('purgedAt') !== 'number'
}
const tombstone = async (d: Device, path: string[]) => {
  const s = await snapOf(d, path)
  return s.exists() ? Object.keys(s.data()!).sort() : null
}
const live = async (d: Device, kind: string) =>
  (await getDocs(collection(d.db, 'users', d.uid, kind))).docs.filter((x) => typeof x.get('purgedAt') !== 'number').length
const count = async (d: Device, kind: string) => (await getDocs(collection(d.db, 'users', d.uid, kind))).size

describe('purgeExpired', () => {
  it('deletes only items trashed more than 30 days ago, with their versions', { timeout: 30000 }, async () => {
    const d = await openDevice(uniqueEmail('purge'), true)
    for (const kind of ALL) {
      await seed(d, kind, 'live', null)
      await seed(d, kind, 'recent', ago(10))
      await seed(d, kind, 'edge', ago(29))
      await seed(d, kind, 'old', ago(31))
    }
    for (const p of ['live', 'recent', 'old']) {
      await seedVersion(d, p, `${p}-v1`)
      await seedVersion(d, p, `${p}-v2`)
    }

    const n = await purgeExpired(d.ctx, NOW)

    expect(n).toBe(ALL.length + 2)
    for (const kind of ALL) {
      expect(await exists(d, [kind, 'old'])).toBe(false)
      for (const keep of ['live', 'recent', 'edge']) expect(await exists(d, [kind, keep])).toBe(true)
    }
    expect(await tombstone(d, ['tasks', 'old'])).toEqual(['purgedAt', 'syncedAt', 'updatedAt'])
    expect(await count(d, 'pages/old/versions')).toBe(0)
    expect(await count(d, 'pages/live/versions')).toBe(2)
    expect(await count(d, 'pages/recent/versions')).toBe(2)
  })

  it('never touches live items, even very old ones, and ignores a non-numeric deletedAt', { timeout: 30000 }, async () => {
    const d = await openDevice(uniqueEmail('purge-live'), true)
    await seed(d, 'tasks', 'live', null, { updatedAt: 1 })
    await seed(d, 'tasks', 'weird', 'yesterday')
    await setDoc(doc(d.db, 'users', d.uid, 'tasks', 'missing'), { title: 'no deletedAt field' })
    expect(await purgeExpired(d.ctx, NOW)).toBe(0)
    expect(await live(d, 'tasks')).toBe(3)
  })

  it('deletes at most 100 documents per run', { timeout: 60000 }, async () => {
    const d = await openDevice(uniqueEmail('purge-cap'), true)
    for (let i = 0; i < 120; i++) await seed(d, 'tasks', `t${i}`, ago(40))
    expect(await purgeExpired(d.ctx, NOW)).toBe(100)
    expect(await live(d, 'tasks')).toBe(20)
    expect(await purgeExpired(d.ctx, NOW)).toBe(20)
    expect(await live(d, 'tasks')).toBe(0)
  })

  it('counts versions toward the cap and never splits a page from its history', { timeout: 30000 }, async () => {
    const d = await openDevice(uniqueEmail('purge-cap-pages'), true)
    for (const p of ['a', 'b']) {
      await seed(d, 'pages', p, ago(40))
      for (let i = 0; i < 4; i++) await seedVersion(d, p, `${p}${i}`)
    }
    expect(await purgeExpired(d.ctx, NOW, 7)).toBe(5)
    expect(await exists(d, ['pages', 'a'])).toBe(false)
    expect(await exists(d, ['pages', 'b'])).toBe(true)
    expect(await count(d, 'pages/b/versions')).toBe(4)
  })
})

describe('purge guards', () => {
  it('does not purge a doc trashed long ago by clock but synced recently', { timeout: 30000 }, async () => {
    const d = await openDevice(uniqueEmail('purge-skew'), true)
    await seed(d, 'tasks', 'skewed', ago(31), { syncedAt: Timestamp.fromMillis(NOW) })
    await seed(d, 'tasks', 'nosync', ago(31), { syncedAt: null })
    expect(await purgeExpired(d.ctx, NOW)).toBe(0)
    expect(await live(d, 'tasks')).toBe(2)
  })

  it('rules refuse a purge write against a doc restored meanwhile, and the batch stays atomic', { timeout: 30000 }, async () => {
    const d = await openDevice(uniqueEmail('purge-race'), true)
    await seed(d, 'pages', 'p', ago(40), { parentId: null, content: 'keep me' })
    await seedVersion(d, 'p', 'v1')
    // Another device restores the page.
    await setDoc(doc(d.db, 'users', d.uid, 'pages', 'p'), { deletedAt: null }, { merge: true })
    // This device had read it as expired and now writes the purge batch.
    const batch = writeBatch(d.db)
    batch.delete(doc(d.db, 'users', d.uid, 'pages', 'p', 'versions', 'v1'))
    batch.set(doc(d.db, 'users', d.uid, 'pages', 'p'), { purgedAt: NOW, updatedAt: NOW, syncedAt: serverTimestamp() })
    await expect(batch.commit()).rejects.toThrow()
    const page = await snapOf(d, ['pages', 'p'])
    expect(page.get('title')).toBe('p')
    expect(page.get('content')).toBe('keep me')
    expect(await count(d, 'pages/p/versions')).toBe(1)
    await deleteForever(d.ctx, 'pages', 'p') // its own re-check refuses a live page too
    expect(await exists(d, ['pages', 'p'])).toBe(true)
  })
})

describe('purging an OJT log', () => {
  it('takes its entries too, live or trashed, counted against the cap, and leaves other logs alone', { timeout: 30000 }, async () => {
    const d = await openDevice(uniqueEmail('purge-log'), true)
    await seed(d, 'hoursLogs', 'old', ago(40))
    await seed(d, 'hoursLogs', 'live', null)
    await setDoc(doc(d.db, 'users', d.uid, 'hoursEntries', 'e-live'), { logId: 'old', deletedAt: null })
    await seed(d, 'hoursEntries', 'e-trashed', ago(35), { logId: 'old' })
    await setDoc(doc(d.db, 'users', d.uid, 'hoursEntries', 'e-other'), { logId: 'live', deletedAt: null })

    const n = await purgeExpired(d.ctx, NOW)

    expect(n).toBe(3)
    expect(await exists(d, ['hoursLogs', 'old'])).toBe(false)
    expect(await exists(d, ['hoursEntries', 'e-live'])).toBe(false)
    expect(await exists(d, ['hoursEntries', 'e-trashed'])).toBe(false)
    expect(await exists(d, ['hoursEntries', 'e-other'])).toBe(true)
    expect(await exists(d, ['hoursLogs', 'live'])).toBe(true)
  })
})

describe('purging a big OJT log', () => {
  it('tombstones it in chunks over several runs, the log last', { timeout: 120000 }, async () => {
    const d = await openDevice(uniqueEmail('purge-big'), true)
    await seed(d, 'hoursLogs', 'big', ago(40))
    // Live entries: trashing them gives a fresh syncedAt, so only the log's own chunking can purge them.
    for (let i = 0; i < 150; i++) await setDoc(doc(d.db, 'users', d.uid, 'hoursEntries', `e${i}`), { logId: 'big', deletedAt: null })

    const first = await purgeExpired(d.ctx, NOW)
    expect(first).toBe(100)
    // Only the chunk was trashed: the other 50 entries are still live.
    const stillLive = (await getDocs(collection(d.db, 'users', d.uid, 'hoursEntries'))).docs.filter((x) => x.get('deletedAt') === null).length
    expect(stillLive).toBe(50)
    expect(await exists(d, ['hoursLogs', 'big'])).toBe(true) // entries remain, so the log stays

    await purgeExpired(d.ctx, NOW)
    expect(await exists(d, ['hoursLogs', 'big'])).toBe(false)
    expect(await tombstone(d, ['hoursLogs', 'big'])).toEqual(['purgedAt', 'syncedAt', 'updatedAt'])
    expect(await live(d, 'hoursEntries')).toBe(0)
    expect(await count(d, 'hoursEntries')).toBe(150)
    expect(await purgeExpired(d.ctx, NOW)).toBe(0)
  })
})

describe('tombstones', () => {
  it('a tombstone is never purged twice and a restore cannot revive it', { timeout: 30000 }, async () => {
    const d = await openDevice(uniqueEmail('purge-tomb'), true)
    await seed(d, 'pages', 'old', ago(40), { parentId: null, order: 1 })
    expect(await purgeExpired(d.ctx, NOW)).toBe(1)
    expect(await purgeExpired(d.ctx, NOW)).toBe(0)
    // Device B had not seen the tombstone and restores: the merge keeps purgedAt.
    restorePage(d.ctx, [{ id: 'old', deletedAt: ago(40), parentId: null } as never], 'old')
    await d.flush()
    expect(await exists(d, ['pages', 'old'])).toBe(false)
    const seen: string[][] = []
    const stop = listenLocalPages(d.ctx, (pages) => seen.push(pages.map((p) => p.id)))
    await waitFor(() => seen.length > 0, 10000, 'local snapshot')
    stop()
    expect(seen.at(-1)).not.toContain('old')
  })

  it('another device learns of a purge through its delta listener and drops the item', { timeout: 30000 }, async () => {
    const email = uniqueEmail('purge-two')
    const a = await openDevice(email, true)
    const b = await openDevice(email, false)
    await seed(a, 'tasks', 'old', ago(40))
    await seed(a, 'tasks', 'keep', null, { syncedAt: Timestamp.fromMillis(NOW) })
    let items: string[] = []
    const storage = memoryStorage()
    const start = () =>
      startCollectionSync<string>({
        ctx: b.ctx, uid: b.uid, collection: 'tasks',
        toModel: (s) => s.id, onItems: (i) => { items = i }, onServerSynced: () => {},
        isOnline: () => true, notifyPending: () => {}, storage,
      })
    const first = start()
    await waitFor(() => items.includes('old') && items.includes('keep'), 10000, 'B sees both')
    await waitFor(() => Number(storage.getItem(`lockin.cursor.${b.uid}.tasks`)) > 0, 10000, 'cursor advances')
    first() // B is closed; the purge happens while it is away, and its cursor is past the old doc
    expect(await purgeExpired(a.ctx, NOW)).toBe(1)
    const stop = start()
    await waitFor(() => !items.includes('old'), 10000, 'B drops purged item')
    expect(items).toEqual(['keep'])
    stop()
  })
})

describe('deleteForever', () => {
  it('removes a page with its versions and the descendants trashed with it, nothing else', { timeout: 30000 }, async () => {
    const d = await openDevice(uniqueEmail('forever'), true)
    await seed(d, 'pages', 'root', ago(2), { parentId: null })
    await seed(d, 'pages', 'child', ago(2), { parentId: 'root' })
    await seed(d, 'pages', 'earlier', ago(5), { parentId: 'root' })
    await seed(d, 'pages', 'other', ago(2), { parentId: null })
    await seedVersion(d, 'root', 'r1')
    await seedVersion(d, 'child', 'c1')
    await seedVersion(d, 'earlier', 'e1')

    await deleteForever(d.ctx, 'pages', 'root')

    expect(await exists(d, ['pages', 'root'])).toBe(false)
    expect(await exists(d, ['pages', 'child'])).toBe(false)
    expect(await count(d, 'pages/root/versions')).toBe(0)
    expect(await count(d, 'pages/child/versions')).toBe(0)
    expect(await exists(d, ['pages', 'earlier'])).toBe(true)
    expect(await count(d, 'pages/earlier/versions')).toBe(1)
    expect(await exists(d, ['pages', 'other'])).toBe(true)
  })

  it('removes a trashed task, and refuses a live one', { timeout: 30000 }, async () => {
    const d = await openDevice(uniqueEmail('forever-task'), true)
    await seed(d, 'tasks', 'gone', ago(1))
    await seed(d, 'tasks', 'live', null)
    await deleteForever(d.ctx, 'tasks', 'gone')
    await deleteForever(d.ctx, 'tasks', 'live')
    expect(await exists(d, ['tasks', 'gone'])).toBe(false)
    expect(await exists(d, ['tasks', 'live'])).toBe(true)
  })
})

describe('pictures of a deleted note', () => {
  const note = (...ids: string[]) => ({ content: JSON.stringify({ type: 'doc', content: ids.map((imageId) => ({ type: 'noteImage', attrs: { imageId } })) }) })
  const images = async (d: Device) => (await getDocs(collection(d.db, 'users', d.uid, 'images'))).docs.map((x) => x.id).sort()

  it('go with it, except those another note or a template shows', { timeout: 30000 }, async () => {
    const d = await openDevice(uniqueEmail('purge-images'), true)
    for (const id of ['only', 'history', 'shared', 'trashed', 'template', 'unrelated']) await setDoc(doc(d.db, 'users', d.uid, 'images', id), { data: 'x' })
    await seed(d, 'pages', 'old', ago(31), note('only', 'shared', 'trashed', 'template'))
    await setDoc(doc(d.db, 'users', d.uid, 'pages', 'old', 'versions', 'v'), { ...note('history'), savedAt: 1 })
    await seed(d, 'pages', 'live', null, note('shared', 'unrelated'))
    await seed(d, 'pages', 'recent', ago(3), note('trashed'))
    await seed(d, 'templates', 't', null, note('template'))

    await purgeExpired(d.ctx, NOW)

    expect(await exists(d, ['pages', 'old'])).toBe(false)
    expect(await images(d)).toEqual(['shared', 'template', 'trashed', 'unrelated'])
    // Not in Trash for good: the live note keeps what it shows.
    await deleteForever(d.ctx, 'pages', 'recent')
    expect(await images(d)).toEqual(['shared', 'template', 'unrelated'])
    await deleteForever(d.ctx, 'pages', 'live')
    expect(await images(d)).toEqual(['shared', 'template', 'unrelated'])
  })

  it('go when a page is deleted together with the page under it that shows the same one', { timeout: 30000 }, async () => {
    const d = await openDevice(uniqueEmail('purge-images-two'), true)
    await setDoc(doc(d.db, 'users', d.uid, 'images', 'both'), { data: 'x' })
    await seed(d, 'pages', 'root', ago(2), { parentId: null, ...note('both') })
    await seed(d, 'pages', 'child', ago(2), { parentId: 'root', ...note('both') })
    await deleteForever(d.ctx, 'pages', 'root')
    expect(await images(d)).toEqual([])
  })
})

// @vitest-environment node
import { collection, doc, getDoc, getDocs, setDoc } from 'firebase/firestore'
import { afterAll, describe, expect, it } from 'vitest'
import { deleteForever, purgeExpired } from '../../src/trash/purgeRepo'
import { closeAllDevices, openDevice, uniqueEmail, type Device } from './helpers'

afterAll(async () => {
  await closeAllDevices()
})

const DAY = 86_400_000
const NOW = Date.UTC(2026, 11, 16)
const ago = (days: number) => NOW - days * DAY

const seed = (d: Device, kind: string, id: string, deletedAt: number | string | null, extra: object = {}) =>
  setDoc(doc(d.db, 'users', d.uid, kind, id), { title: id, name: id, deletedAt, ...extra })
const seedVersion = (d: Device, pageId: string, id: string) =>
  setDoc(doc(d.db, 'users', d.uid, 'pages', pageId, 'versions', id), { content: id, savedAt: 1 })
const exists = async (d: Device, path: string[]) => (await getDoc(doc(d.db, 'users', d.uid, ...(path as [string, ...string[]])))).exists()
const count = async (d: Device, kind: string) => (await getDocs(collection(d.db, 'users', d.uid, kind))).size

describe('purgeExpired', () => {
  it('deletes only items trashed more than 30 days ago, with their versions', { timeout: 30000 }, async () => {
    const d = await openDevice(uniqueEmail('purge'), true)
    for (const kind of ['pages', 'tasks', 'habits', 'goals', 'quotes', 'templates']) {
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

    expect(n).toBe(6 * 1 + 2)
    for (const kind of ['pages', 'tasks', 'habits', 'goals', 'quotes', 'templates']) {
      expect(await exists(d, [kind, 'old'])).toBe(false)
      for (const keep of ['live', 'recent', 'edge']) expect(await exists(d, [kind, keep])).toBe(true)
    }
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
    expect(await count(d, 'tasks')).toBe(3)
  })

  it('deletes at most 100 documents per run', { timeout: 60000 }, async () => {
    const d = await openDevice(uniqueEmail('purge-cap'), true)
    for (let i = 0; i < 120; i++) await seed(d, 'tasks', `t${i}`, ago(40))
    expect(await purgeExpired(d.ctx, NOW)).toBe(100)
    expect(await count(d, 'tasks')).toBe(20)
    expect(await purgeExpired(d.ctx, NOW)).toBe(20)
    expect(await count(d, 'tasks')).toBe(0)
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

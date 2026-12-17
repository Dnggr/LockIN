// @vitest-environment node
import { collection, disableNetwork, doc, enableNetwork, getDoc, getDocFromCache, getDocsFromServer, serverTimestamp, setDoc, waitForPendingWrites, type Firestore, type Timestamp } from 'firebase/firestore'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Page } from '../../src/notes/pageModel'
import { createPage, listenLocalPages, listenRemoteChanges, readPageFromCache, restorePage, savePage, trashPage } from '../../src/notes/pagesRepo'
import { createSyncCursor } from '../../src/sync/syncCursor'
import { closeAllDevices, memoryStorage, openDevice, uniqueEmail, waitFor } from './helpers'

afterEach(async () => {
  await closeAllDevices()
})

const pageRef = (d: { db: Firestore; uid: string }, id: string) => doc(d.db, 'users', d.uid, 'pages', id)

/** Latest snapshot from listenLocalPages, for tests that need the Page[] the UI would hold. */
function localPages(ctx: Parameters<typeof listenLocalPages>[0]) {
  const state = { pages: [] as Page[], pending: false, calls: 0 }
  const unsub = listenLocalPages(ctx, (pages, pending) => {
    state.pages = pages
    state.pending = pending
    state.calls++
  })
  return { state, unsub }
}

describe('pagesRepo', () => {
  it('createPage then savePage updates the doc', async () => {
    const d = await openDevice(uniqueEmail('save'), true)
    const id = createPage(d.ctx, { parentId: null, order: 1000 })
    expect(typeof id).toBe('string')
    savePage(d.ctx, id, { content: '{"type":"doc"}' })
    savePage(d.ctx, id, { title: 'Hello' }) // title-only save must not wipe content
    await d.flush()
    const snap = await getDoc(pageRef(d, id))
    const data = snap.data()!
    expect(data).toMatchObject({ title: 'Hello', content: '{"type":"doc"}', parentId: null, order: 1000, deletedAt: null })
    expect(typeof data.updatedAt).toBe('number')
    expect(data.syncedAt).not.toBeNull()
  })

  it('readPageFromCache sees a live page and treats a purged tombstone as gone', async () => {
    const d = await openDevice(uniqueEmail('rpc'), true)
    const id = createPage(d.ctx, { parentId: null, order: 1000 })
    savePage(d.ctx, id, { title: 'Kept' })
    await d.flush()
    expect(await readPageFromCache(d.ctx, id)).toMatchObject({ id, title: 'Kept' })
    await setDoc(pageRef(d, id), { deletedAt: Date.now() }, { merge: true })
    await d.flush()
    await setDoc(pageRef(d, id), { purgedAt: Date.now(), updatedAt: Date.now(), syncedAt: serverTimestamp() })
    expect(await readPageFromCache(d.ctx, id)).toBeNull()
  })

  it('pinned is written by savePage, read as false when absent, and survives trash and restore', async () => {
    const d = await openDevice(uniqueEmail('pin'), true)
    await setDoc(pageRef(d, 'old'), { updatedAt: 5 }) // a page from before pins
    const id = createPage(d.ctx, { parentId: null, order: 1000, title: 'Pin me' })
    savePage(d.ctx, id, { pinned: true })
    await d.flush()
    expect((await getDoc(pageRef(d, id))).data()).toMatchObject({ pinned: true, title: 'Pin me' })
    const local = localPages(d.ctx)
    await waitFor(() => local.state.pages.length === 2, 10000, 'both pages listed')
    expect(local.state.pages.find((p) => p.id === 'old')?.pinned).toBe(false)
    expect(local.state.pages.find((p) => p.id === id)?.pinned).toBe(true)
    trashPage(d.ctx, local.state.pages, id)
    await d.flush()
    restorePage(d.ctx, local.state.pages, id)
    await d.flush()
    expect((await getDoc(pageRef(d, id))).data()).toMatchObject({ pinned: true, deletedAt: null })
    local.unsub()
  })

  it('local listener receives pages fetched only by the delta listener', { timeout: 20000 }, async () => {
    const email = uniqueEmail('split')
    const d1 = await openDevice(email, true)
    const id = createPage(d1.ctx, { parentId: null, order: 1000, title: 'From device 1' })
    await d1.flush()

    const d2 = await openDevice(email, false)
    const local = localPages(d2.ctx)
    const unsubRemote = listenRemoteChanges(d2.ctx, createSyncCursor(memoryStorage(), d2.uid))
    await waitFor(() => local.state.pages.some((p) => p.id === id && p.title === 'From device 1'), 10000, 'page reaches local listener')
    local.unsub()
    unsubRemote()
  })

  it('local listener maps partial docs with defaults and keeps deleted pages', async () => {
    const d = await openDevice(uniqueEmail('defaults'), true)
    await setDoc(pageRef(d, 'partial'), { updatedAt: 5 })
    const id = createPage(d.ctx, { parentId: null, order: 1 })
    trashPage(d.ctx, [], id)
    await d.flush()
    const local = localPages(d.ctx)
    await waitFor(() => local.state.pages.length === 2, 5000, 'two pages')
    const partial = local.state.pages.find((p) => p.id === 'partial')!
    expect(partial).toEqual({ id: 'partial', title: '', content: '', parentId: null, order: 0, updatedAt: 5, syncedAt: null, deletedAt: null, pinned: false })
    expect(local.state.pages.find((p) => p.id === id)!.deletedAt).toEqual(expect.any(Number))
    local.unsub()
  })

  it('cursor ignores pending local writes', { timeout: 20000 }, async () => {
    const d = await openDevice(uniqueEmail('pending'), true)
    const cursor = createSyncCursor(memoryStorage(), d.uid)
    const unsubRemote = listenRemoteChanges(d.ctx, cursor)
    const first = createPage(d.ctx, { parentId: null, order: 1 })
    await d.flush()
    await waitFor(() => cursor.get().toMillis() > 0, 10000, 'cursor advances for acknowledged write')
    const before = cursor.get().toMillis()

    const local = localPages(d.ctx)
    await disableNetwork(d.db)
    const offlineId = createPage(d.ctx, { parentId: null, order: 2 })
    savePage(d.ctx, first, { title: 'edited offline' })
    await waitFor(() => local.state.pages.some((p) => p.id === offlineId), 5000, 'offline write visible locally')
    expect(local.state.pending).toBe(true)
    expect(local.state.pages.find((p) => p.id === offlineId)!.syncedAt).toBeNull()
    await new Promise((r) => setTimeout(r, 300))
    expect(cursor.get().toMillis()).toBe(before)

    await enableNetwork(d.db)
    await waitForPendingWrites(d.db)
    await d.flush()
    await waitFor(() => cursor.get().toMillis() > before, 10000, 'cursor advances after ack')
    const acked = (await getDoc(pageRef(d, offlineId))).get('syncedAt') as Timestamp
    expect(cursor.get().toMillis()).toBeGreaterThanOrEqual(acked.toMillis())
    local.unsub()
    unsubRemote()
  })

  it('queued offline writes upload on reconnect', { timeout: 30000 }, async () => {
    const email = uniqueEmail('queue')
    const d1 = await openDevice(email, true)
    await disableNetwork(d1.db)
    const ids: string[] = []
    for (let i = 0; i < 20; i++) {
      const id = createPage(d1.ctx, { parentId: null, order: i })
      savePage(d1.ctx, id, { title: `Page ${i}`, content: `content ${i}` })
      ids.push(id)
    }
    await enableNetwork(d1.db)
    await waitForPendingWrites(d1.db)
    await d1.flush()

    const d2 = await openDevice(email, false)
    const snap = await getDocsFromServer(collection(d2.db, 'users', d2.uid, 'pages'))
    expect(snap.size).toBe(20)
    const byId = new Map(snap.docs.map((s) => [s.id, s.data()]))
    ids.forEach((id, i) => expect(byId.get(id)).toMatchObject({ title: `Page ${i}`, content: `content ${i}` }))
  })

  it('trash cascades and restore brings children back', { timeout: 20000 }, async () => {
    const d = await openDevice(uniqueEmail('trash'), true)
    const local = localPages(d.ctx)
    const a = createPage(d.ctx, { parentId: null, order: 1, title: 'A' })
    const b = createPage(d.ctx, { parentId: a, order: 1, title: 'B' })
    const c = createPage(d.ctx, { parentId: b, order: 1, title: 'C' })
    await waitFor(() => local.state.pages.length === 3, 5000, 'three pages')

    trashPage(d.ctx, local.state.pages, a)
    await d.flush()
    const deleted = await Promise.all([a, b, c].map(async (id) => (await getDoc(pageRef(d, id))).get('deletedAt')))
    expect(deleted[0]).toEqual(expect.any(Number))
    expect(deleted).toEqual([deleted[0], deleted[0], deleted[0]])

    await waitFor(() => local.state.pages.every((p) => p.deletedAt !== null), 5000, 'local sees trash')
    restorePage(d.ctx, local.state.pages, a)
    await d.flush()
    for (const id of [a, b, c]) {
      const s = await getDoc(pageRef(d, id))
      expect(s.get('deletedAt')).toBeNull()
    }
    expect((await getDoc(pageRef(d, b))).get('parentId')).toBe(a)
    local.unsub()
  })

  it('restore keeps pages trashed earlier separately in Trash', { timeout: 20000 }, async () => {
    const d = await openDevice(uniqueEmail('trash2'), true)
    const local = localPages(d.ctx)
    const a = createPage(d.ctx, { parentId: null, order: 1 })
    const b = createPage(d.ctx, { parentId: a, order: 1 })
    const c = createPage(d.ctx, { parentId: a, order: 2 })
    await waitFor(() => local.state.pages.length === 3, 5000, 'three pages')
    const spy = vi.spyOn(Date, 'now').mockReturnValue(1_000)
    try {
      trashPage(d.ctx, local.state.pages, c)
    } finally {
      spy.mockRestore()
    }
    await waitFor(() => local.state.pages.find((p) => p.id === c)!.deletedAt === 1_000, 5000, 'c trashed')
    trashPage(d.ctx, local.state.pages, a)
    await waitFor(() => local.state.pages.find((p) => p.id === a)!.deletedAt !== null, 5000, 'a trashed')
    expect(local.state.pages.find((p) => p.id === c)!.deletedAt).toBe(1_000)
    restorePage(d.ctx, local.state.pages, a)
    await d.flush()
    expect((await getDoc(pageRef(d, a))).get('deletedAt')).toBeNull()
    expect((await getDoc(pageRef(d, b))).get('deletedAt')).toBeNull()
    expect((await getDoc(pageRef(d, c))).get('deletedAt')).toBe(1_000)
    local.unsub()
  })

  it('trashing a page already in Trash is a no-op, so restore still brings its children back', { timeout: 20000 }, async () => {
    const d = await openDevice(uniqueEmail('retrash'), true)
    const local = localPages(d.ctx)
    const a = createPage(d.ctx, { parentId: null, order: 1 })
    const b = createPage(d.ctx, { parentId: a, order: 1 })
    await waitFor(() => local.state.pages.length === 2, 5000, 'two pages')
    let spy = vi.spyOn(Date, 'now').mockReturnValue(1_000)
    try {
      trashPage(d.ctx, local.state.pages, a)
    } finally {
      spy.mockRestore()
    }
    await waitFor(() => local.state.pages.every((p) => p.deletedAt === 1_000), 5000, 'trashed')
    spy = vi.spyOn(Date, 'now').mockReturnValue(2_000)
    try {
      trashPage(d.ctx, local.state.pages, a)
    } finally {
      spy.mockRestore()
    }
    await d.flush()
    expect((await getDoc(pageRef(d, a))).get('deletedAt')).toBe(1_000)
    restorePage(d.ctx, local.state.pages, a)
    await d.flush()
    expect((await getDoc(pageRef(d, a))).get('deletedAt')).toBeNull()
    expect((await getDoc(pageRef(d, b))).get('deletedAt')).toBeNull()
    local.unsub()
  })

  it('restore of a child whose parent is still in Trash moves it to the root', { timeout: 20000 }, async () => {
    const d = await openDevice(uniqueEmail('orphan'), true)
    const local = localPages(d.ctx)
    const a = createPage(d.ctx, { parentId: null, order: 1 })
    const b = createPage(d.ctx, { parentId: a, order: 1 })
    await waitFor(() => local.state.pages.length === 2, 5000, 'two pages')
    trashPage(d.ctx, local.state.pages, a)
    await waitFor(() => local.state.pages.every((p) => p.deletedAt !== null), 5000, 'trashed')
    restorePage(d.ctx, local.state.pages, b)
    await d.flush()
    const sb = await getDoc(pageRef(d, b))
    expect(sb.get('deletedAt')).toBeNull()
    expect(sb.get('parentId')).toBeNull()
    expect((await getDoc(pageRef(d, a))).get('deletedAt')).toEqual(expect.any(Number))
    local.unsub()
  })

  it('delta listener receives a change written with a stale client clock', { timeout: 20000 }, async () => {
    const email = uniqueEmail('clock')
    const d1 = await openDevice(email, true)
    const first = createPage(d1.ctx, { parentId: null, order: 1, title: 'initial' })
    await d1.flush()
    const firstSyncedAt = (await getDoc(pageRef(d1, first))).get('syncedAt') as Timestamp

    const d2 = await openDevice(email, false)
    const cursor = createSyncCursor(memoryStorage(), d2.uid)
    cursor.advance(firstSyncedAt)

    const threeHoursAgo = Date.now() - 3 * 60 * 60 * 1000
    const spy = vi.spyOn(Date, 'now').mockReturnValue(threeHoursAgo)
    let stale: string
    try {
      stale = createPage(d1.ctx, { parentId: null, order: 2, title: 'stale clock' })
    } finally {
      spy.mockRestore()
    }
    await d1.flush()
    expect((await getDoc(pageRef(d1, stale))).get('updatedAt')).toBe(threeHoursAgo)

    const unsub = listenRemoteChanges(d2.ctx, cursor)
    await waitFor(async () => {
      try {
        await getDocFromCache(pageRef(d2, stale))
        return true
      } catch {
        return false
      }
    }, 10000, 'stale-clock page reaches device 2 cache')
    expect((await getDocFromCache(pageRef(d2, stale))).get('title')).toBe('stale clock')
    // The page at the cursor was not refetched.
    await expect(getDocFromCache(pageRef(d2, first))).rejects.toThrow()
    unsub()
  })
})

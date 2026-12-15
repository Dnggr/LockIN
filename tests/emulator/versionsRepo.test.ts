// @vitest-environment node
import { collection, getDocs } from 'firebase/firestore'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { createPage } from '../../src/notes/pagesRepo'
import { listVersions, MAX_VERSIONS, saveVersion } from '../../src/notes/versionsRepo'
import { closeAllDevices, openDevice, uniqueEmail } from './helpers'

afterAll(async () => {
  await closeAllDevices()
})

describe('versionsRepo', () => {
  it('saveVersion keeps only the newest 10', { timeout: 20000 }, async () => {
    const d = await openDevice(uniqueEmail('versions'), true)
    const pageId = createPage(d.ctx, { parentId: null, order: 1 })
    for (let i = 0; i < 12; i++) {
      const spy = vi.spyOn(Date, 'now').mockReturnValue(1_000_000 + i)
      try {
        saveVersion(d.ctx, pageId, `v${i}`, 'Test device')
      } finally {
        spy.mockRestore()
      }
    }
    await d.flush()

    const versions = await listVersions(d.ctx, pageId)
    expect(MAX_VERSIONS).toBe(10)
    expect(versions.map((v) => v.content)).toEqual(['v11', 'v10', 'v9', 'v8', 'v7', 'v6', 'v5', 'v4', 'v3', 'v2'])
    expect(versions[0]).toMatchObject({ id: expect.any(String), savedAt: 1_000_011, deviceName: 'Test device' })
    const raw = await getDocs(collection(d.db, 'users', d.uid, 'pages', pageId, 'versions'))
    expect(raw.size).toBe(10)
  })

  it('a copy written with a clock 3 hours behind survives pruning', { timeout: 20000 }, async () => {
    const d = await openDevice(uniqueEmail('versions-clock'), true)
    const pageId = createPage(d.ctx, { parentId: null, order: 1 })
    for (let i = 0; i < 10; i++) {
      saveVersion(d.ctx, pageId, `normal ${i}`, 'Test device')
      await d.flush()
    }
    const spy = vi.spyOn(Date, 'now').mockReturnValue(Date.now() - 3 * 60 * 60 * 1000)
    try {
      saveVersion(d.ctx, pageId, 'stale clock', 'Slow device')
    } finally {
      spy.mockRestore()
    }
    await d.flush()

    const raw = await getDocs(collection(d.db, 'users', d.uid, 'pages', pageId, 'versions'))
    expect(raw.size).toBe(10)
    expect(raw.docs.map((s) => s.get('content'))).toContain('stale clock')
    expect(raw.docs.map((s) => s.get('content'))).not.toContain('normal 0')
    expect((await listVersions(d.ctx, pageId))[0].content).toBe('stale clock')
  })
})

// @vitest-environment node
import { collection, deleteDoc, doc, getDocs, setDoc } from 'firebase/firestore'
import { afterAll, expect, it, vi } from 'vitest'
vi.mock('../../src/sync/index', () => ({ flushAll: vi.fn() }))
import { findUnusedImages, removeUnusedImages } from '../../src/trash/unusedImages'
import { closeAllDevices, openDevice, uniqueEmail } from './helpers'

afterAll(closeAllDevices)

const NOW = Date.UTC(2026, 11, 26)
const DAY = 86_400_000
const shows = (id: string) => ({ content: JSON.stringify({ type: 'doc', content: [{ type: 'noteImage', attrs: { imageId: id } }] }) })

it('finds only old pictures that nothing names, and looks again before deleting', { timeout: 30000 }, async () => {
  const d = await openDevice(uniqueEmail('unused'), true)
  const at = (...path: [string, ...string[]]) => doc(d.db, 'users', d.uid, ...path)
  const ids = async () => (await getDocs(collection(d.db, 'users', d.uid, 'images'))).docs.map((x) => x.id).sort()
  for (const id of ['inNote', 'inTrash', 'inTemplate', 'inHistory', 'inBroken', 'gone1', 'gone2']) await setDoc(at('images', id), { data: 'x'.repeat(400), createdAt: NOW - 31 * DAY })
  await setDoc(at('images', 'young'), { data: 'x', createdAt: NOW - 29 * DAY })
  await setDoc(at('images', 'undated'), { data: 'x' })
  await setDoc(at('pages', 'a'), { title: 'a', deletedAt: null, ...shows('inNote') })
  await setDoc(at('pages', 'b'), { title: 'b', deletedAt: NOW - DAY, ...shows('inTrash') })
  await setDoc(at('pages', 'c'), { title: 'c', deletedAt: null, content: '{"type":"noteImage","imageId":"inBroken"' })
  await setDoc(at('pages', 'a', 'versions', 'v'), { savedAt: 1, ...shows('inHistory') })
  await setDoc(at('templates', 't'), { name: 't', deletedAt: null, ...shows('inTemplate') })

  const found = await findUnusedImages(d.ctx, NOW)
  expect(found.map((f) => f.ref.id).sort()).toEqual(['gone1', 'gone2'])
  expect(found[0].bytes).toBe(300)
  expect(await ids()).toHaveLength(9)

  // Put back into a note while the question was on screen; and another became unused, which was not agreed to.
  await setDoc(at('pages', 'd'), { title: 'd', deletedAt: null, ...shows('gone1') })
  await deleteDoc(at('templates', 't'))
  expect(await removeUnusedImages(d.ctx, found, NOW)).toBe(1)
  expect(await ids()).toEqual(['gone1', 'inBroken', 'inHistory', 'inNote', 'inTemplate', 'inTrash', 'undated', 'young'])
})

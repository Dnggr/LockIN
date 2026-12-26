// @vitest-environment node
import { collection, doc, getDocs, setDoc } from 'firebase/firestore'
import { afterAll, afterEach, expect, it, vi } from 'vitest'

// The notes store reads localStorage as it loads.
vi.hoisted(() => {
  const m = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) })
})
vi.mock('../../src/sync/index', () => ({ isOnline: () => true, syncTracker: { run: vi.fn() }, registerFlush: vi.fn(), flushAll: vi.fn() }))
vi.mock('../../src/firebase/app', () => ({ db: {}, auth: {} }))

import { importMarkdown } from '../../src/account/importNotes'
import { hasUnknownContent } from '../../src/notes/noteExtensions'
import { buildTree, type Page, type TreeNode } from '../../src/notes/pageModel'
import { usePagesStore } from '../../src/notes/pagesStore'
import { closeAllDevices, openDevice, uniqueEmail, type Device } from './helpers'

afterAll(closeAllDevices)
afterEach(() => usePagesStore.setState({ pages: [] }))

const pagesOf = async (d: Device) =>
  (await getDocs(collection(d.db, 'users', d.uid, 'pages'))).docs.map((s) => ({ id: s.id, ...s.data() }) as Page)
const outline = (nodes: TreeNode[]): unknown[] => nodes.map((n) => (n.children.length ? [n.page.title, outline(n.children)] : n.page.title))
const page = (id: string, title: string, o: Partial<Page> = {}): Page =>
  ({ id, title, content: '', parentId: null, order: 1000, updatedAt: 1, syncedAt: null, deletedAt: null, ...o })

it('several files land under one dated note, nested, with links to each other and to notes already here', { timeout: 30000 }, async () => {
  const d = await openDevice(uniqueEmail('md'), true)
  const here = [page('mine', 'My Plan', { order: 5000 }), page('bin', 'Binned', { deletedAt: 3 })]
  for (const { id, ...p } of here) await setDoc(doc(d.db, 'users', d.uid, 'pages', id), p)
  usePagesStore.setState({ pages: here })

  const r = await importMarkdown(d.ctx, [
    { path: 'Travel.md', text: 'See [[cebu]], [[my plan]], [[Binned]] and [[Nowhere]].' },
    { path: 'Travel/Cebu.md', text: '- [x] book\n\nBack to [[Travel]]' },
    { path: 'Ideas/One.txt', text: 'one' },
  ])
  await d.flush()
  expect(r).toMatchObject({ added: 4, failed: 0 })

  const pages = await pagesOf(d)
  const tree = buildTree(pages)
  expect(outline(tree)).toEqual(['My Plan', [expect.stringMatching(/^Imported \d{4}-\d\d-\d\d$/), [['Ideas', ['One']], ['Travel', ['Cebu']]]]])
  expect(tree[1].page.id).toBe(r.openId)
  const by = (t: string) => pages.find((p) => p.title === t)!
  const links = (p: Page) => [...p.content.matchAll(/"pageId":"([^"]+)"/g)].map((m) => m[1])
  expect(links(by('Travel'))).toEqual([by('Cebu').id, 'mine'])
  expect(by('Travel').content).toContain('[[Binned]] and [[Nowhere]]')
  expect(links(by('Cebu'))).toEqual([by('Travel').id])
  for (const p of pages) expect(hasUnknownContent(p.content)).toBe(false)
  expect(by('Cebu')).toMatchObject({ deletedAt: null, updatedAt: expect.any(Number), syncedAt: expect.anything() })
})

it('one file becomes one top-level note after the others', { timeout: 30000 }, async () => {
  const d = await openDevice(uniqueEmail('md1'), true)
  usePagesStore.setState({ pages: [page('a', 'A', { order: 7000 })] })
  const r = await importMarkdown(d.ctx, [{ path: 'Note.md', text: '# Note\n\nHi' }])
  await d.flush()
  const [p] = await pagesOf(d)
  expect(p).toMatchObject({ id: r.openId, title: 'Note', parentId: null, order: 8000 })
  expect(r).toMatchObject({ added: 1, failed: 0 })
})

it('a file over the note limit is reported and nothing is left behind', async () => {
  const d = await openDevice(uniqueEmail('mdbig'), true)
  expect(await importMarkdown(d.ctx, [{ path: 'big.txt', text: 'x'.repeat(600_000) }])).toEqual({ added: 0, failed: 1, picturesFailed: 0, openId: null })
  expect(await pagesOf(d)).toEqual([])
})

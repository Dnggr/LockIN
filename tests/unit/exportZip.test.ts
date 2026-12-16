import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { unzipSync, strFromU8, type FlateError } from 'fflate'
import { toMarkdown } from '../../src/account/markdown'

type AsyncFlateStreamHandler = (err: FlateError | null, data: Uint8Array, final: boolean) => void
const zipSync = vi.hoisted(() => vi.fn())
const asyncFail = vi.hoisted(() => ({ on: false }))
const noteCount = vi.hoisted(() => ({ n: 0, text: '' }))
vi.mock('fflate', async (orig) => {
  const real = await orig<typeof import('fflate')>()
  class FailingZip extends real.Zip {
    constructor(cb: AsyncFlateStreamHandler) {
      super((err, chunk, final) => (asyncFail.on ? cb(new Error('zip boom') as never, null as never, true) : cb(err, chunk, final)))
    }
  }
  return {
    ...real,
    zipSync: (...a: unknown[]) => { zipSync(...a); throw new Error('zipSync freezes the window') },
    Zip: FailingZip,
  }
})
vi.mock('firebase/firestore', async (orig) => ({
  ...(await orig<object>()),
  collection: (_db: unknown, ...path: string[]) => path.slice(2).join('/'),
  getDocs: async (path: string) => ({
    docs: path === 'pages'
      ? Array.from({ length: noteCount.n }, (_, i) => ({ id: `p${i}`, get: () => undefined, data: () => note(i) }))
      : [],
  }),
}))

import { buildExport } from '../../src/account/exportData'

const note = (i: number) => ({
  title: `Note ${i}`,
  content: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: noteCount.text || `body ${i}` }] }] }),
})
const ctx = { db: {}, uid: 'u', run: vi.fn() } as never

beforeEach(() => { asyncFail.on = false; noteCount.n = 0; noteCount.text = ''; zipSync.mockClear() })
afterEach(() => vi.restoreAllMocks())

describe('buildExport zips without one long blocking stretch', () => {
  it('resolves a zip without calling zipSync', async () => {
    const bytes = await buildExport(ctx)
    expect(bytes).toBeInstanceOf(Uint8Array)
    expect(bytes.length).toBeGreaterThan(0)
    expect(zipSync).not.toHaveBeenCalled()
  })
  it('rejects when the zip fails', async () => {
    asyncFail.on = true
    await expect(buildExport(ctx)).rejects.toThrow('zip boom')
  })
  it('yields to the event loop while zipping 50 notes, and the archive is intact', async () => {
    noteCount.n = 50
    const spy = vi.spyOn(globalThis, 'setTimeout')
    const bytes = await buildExport(ctx)
    expect(spy.mock.calls.filter(([, ms]) => ms === 0).length).toBeGreaterThanOrEqual(2)
    const files = unzipSync(bytes)
    expect(Object.keys(files)).toHaveLength(51)
    expect(JSON.parse(strFromU8(files['data.json'])).pages).toHaveLength(50)
    for (let i = 0; i < 50; i++) expect(strFromU8(files[`notes/Note ${i}.md`])).toBe(toMarkdown(note(i).content))
  })
  it('a note over 160 KB goes through the worker path and survives', async () => {
    noteCount.n = 1
    noteCount.text = 'x'.repeat(200_000)
    const files = unzipSync(await buildExport(ctx))
    const md = strFromU8(files['notes/Note 0.md'])
    expect(md).toBe(toMarkdown(note(0).content))
    expect(md.length).toBeGreaterThan(200_000)
  })
})

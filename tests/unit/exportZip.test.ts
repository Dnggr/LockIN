import { beforeEach, describe, expect, it, vi } from 'vitest'

const zipSync = vi.hoisted(() => vi.fn())
const asyncFail = vi.hoisted(() => ({ on: false }))
vi.mock('fflate', async (orig) => {
  const real = await orig<typeof import('fflate')>()
  return {
    ...real,
    zipSync: (...a: unknown[]) => { zipSync(...a); throw new Error('zipSync freezes the window') },
    zip: (files: never, cb: (e: Error | null, d: Uint8Array) => void) =>
      asyncFail.on ? cb(new Error('zip boom'), null as never) : real.zip(files, cb),
  }
})
vi.mock('firebase/firestore', async (orig) => ({
  ...(await orig<object>()),
  collection: () => ({}),
  getDocs: async () => ({ docs: [] }),
}))

import { buildExport } from '../../src/account/exportData'

beforeEach(() => { asyncFail.on = false; zipSync.mockClear() })

describe('buildExport zips asynchronously', () => {
  it('resolves a zip without calling zipSync', async () => {
    const bytes = await buildExport({ db: {}, uid: 'u', run: vi.fn() } as never)
    expect(bytes).toBeInstanceOf(Uint8Array)
    expect(bytes.length).toBeGreaterThan(0)
    expect(zipSync).not.toHaveBeenCalled()
  })
  it('rejects when the zip fails', async () => {
    asyncFail.on = true
    await expect(buildExport({ db: {}, uid: 'u', run: vi.fn() } as never)).rejects.toThrow('zip boom')
  })
})

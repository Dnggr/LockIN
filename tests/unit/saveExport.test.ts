import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const platform = vi.hoisted(() => ({ value: 'web' as 'web' | 'electron' | 'android' }))
const writeFile = vi.hoisted(() => vi.fn())
const share = vi.hoisted(() => vi.fn())

vi.mock('../../src/platform', () => ({ getPlatform: () => platform.value }))
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Cache: 'CACHE' },
  Filesystem: { writeFile: (...a: unknown[]) => writeFile(...a) },
}))
vi.mock('@capacitor/share', () => ({
  Share: { share: (...a: unknown[]) => share(...a) },
}))

import { saveExport } from '../../src/account/saveExport'

const NAME = /^lockin-export-\d{4}-\d{2}-\d{2}\.zip$/

function bigBytes(n: number): Uint8Array {
  const out = new Uint8Array(n)
  for (let i = 0; i < n; i++) out[i] = (i * 31 + (i >> 8)) & 0xff
  return out
}

beforeEach(() => {
  platform.value = 'web'
  writeFile.mockReset().mockResolvedValue({ uri: 'file:///cache/x.zip' })
  share.mockReset().mockResolvedValue({})
  URL.createObjectURL = vi.fn(() => 'blob:x')
  URL.revokeObjectURL = vi.fn()
})

afterEach(() => {
  vi.restoreAllMocks()
})

it.each(['web', 'electron'] as const)('%s: downloads through a blob link and does not touch the plugins', async (p) => {
  platform.value = p
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    expect(this.href).toBe('blob:x')
    expect(this.download).toMatch(NAME)
  })
  await saveExport(new Uint8Array([1, 2, 3]))
  expect(click).toHaveBeenCalledTimes(1)
  expect(URL.createObjectURL).toHaveBeenCalledWith(expect.any(Blob))
  await vi.waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x'))
  expect(writeFile).not.toHaveBeenCalled()
  expect(share).not.toHaveBeenCalled()
})

it('android: writes base64 of a >100 KB array to the cache, then shares the returned uri', async () => {
  platform.value = 'android'
  const bytes = bigBytes(150_001)
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  await saveExport(bytes)
  expect(click).not.toHaveBeenCalled()

  expect(writeFile).toHaveBeenCalledTimes(1)
  const arg = writeFile.mock.calls[0][0]
  expect(arg.path).toMatch(NAME)
  expect(arg.directory).toBe('CACHE')
  const decoded = Uint8Array.from(atob(arg.data), (c) => c.charCodeAt(0))
  expect(decoded.length).toBe(bytes.length)
  expect(decoded).toEqual(bytes)

  expect(share).toHaveBeenCalledWith({
    files: ['file:///cache/x.zip'],
    title: 'LockIN export',
    dialogTitle: 'Save your export',
  })
  expect(share.mock.invocationCallOrder[0]).toBeGreaterThan(writeFile.mock.invocationCallOrder[0])
})

it('android: a cancelled share sheet is not an error', async () => {
  platform.value = 'android'
  share.mockRejectedValueOnce(new Error('Share canceled'))
  await expect(saveExport(new Uint8Array([1]))).resolves.toBeUndefined()
})

it('android: other share errors are rethrown', async () => {
  platform.value = 'android'
  share.mockRejectedValueOnce(new Error('Can\'t share while sharing is in progress'))
  await expect(saveExport(new Uint8Array([1]))).rejects.toThrow('sharing is in progress')
})

it('android: write errors are rethrown and nothing is shared', async () => {
  platform.value = 'android'
  writeFile.mockRejectedValueOnce(new Error('disk full'))
  await expect(saveExport(new Uint8Array([1]))).rejects.toThrow('disk full')
  expect(share).not.toHaveBeenCalled()
})

import { describe, it, expect, vi } from 'vitest'

vi.mock('firebase/firestore', () => ({
  doc: vi.fn(() => ({})),
  getDocFromCache: vi.fn(() => Promise.reject(new Error('unavailable'))),
}))
import { registerFlush, flushAll, waitForLocalCommit } from '../../src/sync/flushRegistry'

describe('flushRegistry', () => {
  it('calls all fns, survives a throwing one, unregister works', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const a = vi.fn(() => { throw new Error('x') })
    const b = vi.fn()
    const offA = registerFlush(a)
    registerFlush(b)
    flushAll()
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledTimes(1)
    expect(err).toHaveBeenCalled()
    offA()
    flushAll()
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledTimes(2)
    err.mockRestore()
  })
  it('waitForLocalCommit swallows the expected cache-miss error', async () => {
    await expect(waitForLocalCommit({} as never)).resolves.toBeUndefined()
  })
})

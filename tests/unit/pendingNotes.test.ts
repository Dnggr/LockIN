import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAutosaver, installExitFlush } from '../../src/notes/autosaver'
import { clearStashed, recoverPending, stashPending } from '../../src/notes/pendingNotes'
import type { Page } from '../../src/notes/pageModel'

const page = (id: string, p: Partial<Page> = {}): Page => ({
  id, title: '', content: '', parentId: null, order: 1000, updatedAt: 0, syncedAt: null, deletedAt: null, ...p,
})
const entry = (id: string, base: number, title = 't') => ({ id, title, content: 'body', base })
const KEY = 'lockin.pendingNotes.u1'

beforeEach(() => localStorage.clear())
afterEach(() => localStorage.clear())

describe('exit backup', () => {
  const setup = () => {
    const order: string[] = []
    const a = createAutosaver({ save: () => order.push('save'), onHistory: vi.fn() })
    let release!: () => void
    const commit = () => new Promise<void>((r) => { release = r })
    const stop = installExitFlush(
      a,
      (entries) => { order.push(`stash:${entries.map((e) => e.title).join()}`); return stashPending('u1', entries.map((e) => ({ ...e, base: 7 }))) },
      (ids, token) => { order.push('committed'); clearStashed('u1', ids, token) },
      commit,
    )
    return { a, order, stop, release: () => release() }
  }

  it('backs up synchronously on pagehide, before the flush, and drops the copy once the commit lands', async () => {
    const { a, order, stop, release } = setup()
    a.change('A', 'Typed title', 'body')
    window.dispatchEvent(new Event('pagehide'))
    expect(order).toEqual(['stash:Typed title', 'save'])
    expect(localStorage.getItem(KEY)).toContain('Typed title')
    release()
    await Promise.resolve(); await Promise.resolve()
    expect(order).toContain('committed')
    expect(localStorage.getItem(KEY)).toBeNull()
    stop(); a.dispose()
  })

  it('keeps the copy while the commit has not landed', () => {
    const { a, stop } = setup()
    a.change('A', 'Typed title', 'body')
    window.dispatchEvent(new Event('pagehide'))
    expect(localStorage.getItem(KEY)).toContain('Typed title')
    stop(); a.dispose()
  })

  it('a newer stash of the same note survives the older commit', () => {
    const t1 = stashPending('u1', [entry('A', 1, 'old')])
    stashPending('u1', [entry('A', 1, 'new')])
    clearStashed('u1', ['A'], t1)
    expect(localStorage.getItem(KEY)).toContain('new')
  })
})

describe('recovery', () => {
  it('applies a copy only when the page is still the one it was typed on', () => {
    stashPending('u1', [entry('A', 1000)])
    const apply = vi.fn()
    expect(recoverPending('u1', [page('A', { updatedAt: 1000 })], apply)).toBe(1)
    expect(apply).toHaveBeenCalledWith(expect.objectContaining({ id: 'A' }), { title: 't', content: 'body' })
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('discards it when anything changed the page since, whichever clock is ahead', () => {
    stashPending('u1', [entry('A', 1000), entry('B', 1000), entry('C', 1000), entry('D', 1000)])
    const apply = vi.fn()
    recoverPending('u1', [page('A', { updatedAt: 1001 }), page('B', { updatedAt: 999 }), page('C', { updatedAt: 1000, deletedAt: 9 })], apply)
    expect(apply).not.toHaveBeenCalled()
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('leaves a note that is being edited right now for the next start', () => {
    stashPending('u1', [entry('A', 1000)])
    const apply = vi.fn()
    recoverPending('u1', [page('A', { updatedAt: 1000 })], apply, (id) => id === 'A')
    expect(apply).not.toHaveBeenCalled()
    expect(localStorage.getItem(KEY)).toContain('body')
  })

  it('belongs to one account', () => {
    stashPending('u1', [entry('A', 1)])
    const apply = vi.fn()
    recoverPending('u2', [page('A', { updatedAt: 1 })], apply)
    expect(apply).not.toHaveBeenCalled()
  })

  it('drops malformed storage silently', () => {
    for (const bad of ['null', '[]', '"x"', '{"A":{"title":1}}', '{oops']) {
      localStorage.setItem(KEY, bad)
      expect(() => recoverPending('u1', [page('A')], vi.fn())).not.toThrow()
    }
  })

  it('a full storage does not throw on the way out', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
    expect(() => stashPending('u1', [entry('A', 1)])).not.toThrow()
    vi.restoreAllMocks()
  })
})

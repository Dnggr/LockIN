import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAutosaver, installExitFlush } from '../../src/notes/autosaver'
import { recoverPending, stashPending } from '../../src/notes/pendingNotes'
import type { Page } from '../../src/notes/pageModel'

const page = (id: string, p: Partial<Page> = {}): Page => ({
  id, title: '', content: '', parentId: null, order: 1000, updatedAt: 0, syncedAt: null, deletedAt: null, ...p,
})

beforeEach(() => localStorage.clear())
afterEach(() => localStorage.clear())

describe('text typed just before a reload', () => {
  it('is backed up synchronously on pagehide, before the flush', () => {
    vi.useFakeTimers()
    const order: string[] = []
    const a = createAutosaver({ save: () => order.push('save'), onHistory: vi.fn() })
    const stop = installExitFlush(a, (entries) => { order.push(`stash:${entries.map((e) => e.title).join()}`) })
    a.change('A', 'Typed title', '{"body":1}')
    window.dispatchEvent(new Event('pagehide'))
    expect(order).toEqual(['stash:Typed title', 'save'])
    stop()
    a.dispose()
    vi.useRealTimers()
  })

  it('is re-applied on the next start when the stored note is older', () => {
    stashPending('u1', [{ id: 'A', title: 'Typed title', content: 'body' }], 5000)
    const save = vi.fn()
    expect(recoverPending('u1', [page('A', { updatedAt: 1000 })], save)).toBe(1)
    expect(save).toHaveBeenCalledWith('A', { title: 'Typed title', content: 'body' })
    // Applied once only.
    expect(recoverPending('u1', [page('A', { updatedAt: 1000 })], save)).toBe(0)
  })

  it('does not overwrite a note that was saved, edited elsewhere, trashed, or belongs to another account', () => {
    stashPending('u1', [{ id: 'A', title: 'a', content: '' }, { id: 'B', title: 'b', content: '' }, { id: 'C', title: 'c', content: '' }], 5000)
    const save = vi.fn()
    recoverPending('u1', [page('A', { updatedAt: 5001 }), page('B', { updatedAt: 1, deletedAt: 9 }), page('C', { updatedAt: 9000 })], save)
    expect(save).not.toHaveBeenCalled()
    stashPending('u1', [{ id: 'A', title: 'x', content: '' }], 5000)
    recoverPending('u2', [page('A', { updatedAt: 1 })], save)
    expect(save).not.toHaveBeenCalled()
  })
})

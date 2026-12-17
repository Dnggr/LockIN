import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({ syncTracker: { run: vi.fn(), notifyPending: vi.fn() }, isOnline: () => true }))
vi.mock('../../src/notes/pagesRepo', () => ({ savePage: vi.fn(), readPageFromCache: vi.fn() }))
vi.mock('../../src/notes/versionsRepo', () => ({ saveVersion: vi.fn() }))
vi.mock('../../src/platform', () => ({ getDeviceName: () => 'Test' }))

import { usePendingNoteRecovery } from '../../src/notes/usePendingNoteRecovery'
import { usePagesStore } from '../../src/notes/pagesStore'
import { autosaver } from '../../src/notes/autosaverInstance'
import { stashPending } from '../../src/notes/pendingNotes'
import { readPageFromCache, savePage } from '../../src/notes/pagesRepo'
import { saveVersion } from '../../src/notes/versionsRepo'
import type { Page } from '../../src/notes/pageModel'

const page = (p: Partial<Page> = {}): Page => ({
  id: 'A', title: 'T', content: 'cached text', parentId: null, order: 1000, updatedAt: 1000, syncedAt: null, deletedAt: null, ...p,
})
const KEY = 'lockin.pendingNotes.u1'
function Probe() { usePendingNoteRecovery(); return null }
const run = async () => { render(<Probe />); await act(async () => { await Promise.resolve(); await Promise.resolve() }) }

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  // The store lags the cache: it still shows an old page.
  usePagesStore.setState({ uid: 'u1', loaded: true, serverSynced: true, pages: [page({ updatedAt: 1, content: 'stale store' })] })
  usePagesStore.setState({ ctx: () => ({ db: {}, uid: 'u1', run: vi.fn() }) as never })
  stashPending('u1', [{ id: 'A', title: 'Typed', content: 'typed text', base: 1 }])
})
afterEach(() => { cleanup(); localStorage.clear() })

describe('usePendingNoteRecovery', () => {
  it('decides against the cache, not the store: the store matches the base, the cache is newer, so nothing is applied', async () => {
    vi.mocked(readPageFromCache).mockResolvedValue(page({ updatedAt: 2000 }))
    await run()
    expect(savePage).not.toHaveBeenCalled()
    // N2: the discarded text lands in history instead of vanishing.
    expect(saveVersion).toHaveBeenCalledTimes(1)
    expect(saveVersion).toHaveBeenCalledWith(expect.anything(), 'A', 'typed text', 'Test')
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('applies when the cache still has the base: history gets the replaced and the recovered text', async () => {
    vi.mocked(readPageFromCache).mockResolvedValue(page({ updatedAt: 1 }))
    await run()
    expect(savePage).toHaveBeenCalledWith(expect.anything(), 'A', { title: 'Typed', content: 'typed text' })
    expect(vi.mocked(saveVersion).mock.calls.map((c) => c[2])).toEqual(['cached text', 'typed text'])
  })

  it('makes no history copy for a discarded text equal to the page', async () => {
    vi.mocked(readPageFromCache).mockResolvedValue(page({ updatedAt: 2000, content: 'typed text' }))
    await run()
    expect(saveVersion).not.toHaveBeenCalled()
  })

  it('skips a note that is being edited and keeps its copy', async () => {
    vi.mocked(readPageFromCache).mockResolvedValue(page({ updatedAt: 1 }))
    autosaver.change('A', 'x', 'y')
    await run()
    expect(savePage).not.toHaveBeenCalled()
    expect(localStorage.getItem(KEY)).toContain('typed text')
    autosaver.dispose()
  })
})

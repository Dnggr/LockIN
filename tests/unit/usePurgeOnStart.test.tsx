import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'

const purgeExpired = vi.fn(() => Promise.resolve(0))
let online = true
vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({ syncTracker: { run: vi.fn(), notifyPending: vi.fn() }, isOnline: () => online }))
vi.mock('../../src/trash/purgeRepo', () => ({ purgeExpired: (...a: unknown[]) => (purgeExpired as (...x: unknown[]) => Promise<number>)(...a) }))

import { usePurgeOnStart, PURGE_DELAY_MS } from '../../src/trash/usePurgeOnStart'
import { usePagesStore } from '../../src/notes/pagesStore'
import { useTasksStore } from '../../src/tasks/tasksStore'

function Probe() { usePurgeOnStart('u1'); return null }

beforeEach(() => {
  vi.clearAllMocks()
  online = true
  vi.useFakeTimers()
  usePagesStore.setState({ loaded: false })
  useTasksStore.setState({ loaded: false })
})
afterEach(() => { cleanup(); vi.useRealTimers() })

describe('usePurgeOnStart', () => {
  it('does not purge before the stores load, then once 10 s after they have', async () => {
    render(<Probe />)
    act(() => { vi.advanceTimersByTime(PURGE_DELAY_MS * 3) })
    expect(purgeExpired).not.toHaveBeenCalled()
    act(() => { usePagesStore.setState({ loaded: true }) })
    act(() => { vi.advanceTimersByTime(PURGE_DELAY_MS * 3) })
    expect(purgeExpired).not.toHaveBeenCalled() // tasks still loading
    act(() => { useTasksStore.setState({ loaded: true }) })
    act(() => { vi.advanceTimersByTime(PURGE_DELAY_MS - 1) })
    await vi.dynamicImportSettled()
    expect(purgeExpired).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(1) })
    await vi.dynamicImportSettled()
    expect(purgeExpired).toHaveBeenCalledTimes(1)
    // Stores reloading later never purges a second time.
    act(() => { useTasksStore.setState({ loaded: false }) })
    act(() => { useTasksStore.setState({ loaded: true }) })
    act(() => { vi.advanceTimersByTime(PURGE_DELAY_MS * 2) })
    await vi.dynamicImportSettled()
    expect(purgeExpired).toHaveBeenCalledTimes(1)
  })

  it('stays quiet offline', async () => {
    online = false
    usePagesStore.setState({ loaded: true })
    useTasksStore.setState({ loaded: true })
    render(<Probe />)
    act(() => { vi.advanceTimersByTime(PURGE_DELAY_MS) })
    await vi.dynamicImportSettled()
    expect(purgeExpired).not.toHaveBeenCalled()
  })
})

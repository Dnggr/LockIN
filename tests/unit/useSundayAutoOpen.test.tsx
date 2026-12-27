import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'

const navigate = vi.fn()
vi.mock('react-router', () => ({ useNavigate: () => navigate }))
vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({ syncTracker: { run: vi.fn(), notifyPending: vi.fn() }, isOnline: () => true }))

import { useSundayAutoOpen, AUTO_OPEN_KEY } from '../../src/review/useSundayAutoOpen'
import { usePagesStore } from '../../src/notes/pagesStore'
import { useTasksStore } from '../../src/tasks/tasksStore'

function Probe() { useSundayAutoOpen(); return null }

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  vi.useFakeTimers({ shouldAdvanceTime: true })
  usePagesStore.setState({ loaded: true })
  useTasksStore.setState({ loaded: true })
})
afterEach(() => { cleanup(); vi.useRealTimers() })

describe('useSundayAutoOpen', () => {
  it('opens the review once on a Sunday and records the date', () => {
    vi.setSystemTime(new Date(2026, 11, 20, 9)) // Sunday
    render(<Probe />)
    expect(navigate).toHaveBeenCalledWith('/review')
    expect(localStorage.getItem(AUTO_OPEN_KEY)).toBe('2026-12-20')
  })
  it('does nothing when already opened today', () => {
    vi.setSystemTime(new Date(2026, 11, 20, 9))
    localStorage.setItem(AUTO_OPEN_KEY, '2026-12-20')
    render(<Probe />)
    expect(navigate).not.toHaveBeenCalled()
  })
  it('does nothing on a Monday', () => {
    vi.setSystemTime(new Date(2026, 11, 21, 9))
    render(<Probe />)
    expect(navigate).not.toHaveBeenCalled()
  })
  it('waits for the stores to load', () => {
    vi.setSystemTime(new Date(2026, 11, 20, 9))
    useTasksStore.setState({ loaded: false })
    render(<Probe />)
    expect(navigate).not.toHaveBeenCalled()
  })
  it('does not leave the page while the user types, and opens at the next launch', () => {
    vi.setSystemTime(new Date(2026, 11, 20, 9))
    useTasksStore.setState({ loaded: false })
    const first = render(<Probe />)
    fireEvent.keyDown(window, { key: 'a' })
    act(() => useTasksStore.setState({ loaded: true }))
    expect(navigate).not.toHaveBeenCalled()
    expect(localStorage.getItem(AUTO_OPEN_KEY)).toBeNull()
    first.unmount()
    render(<Probe />)
    expect(navigate).toHaveBeenCalledWith('/review')
  })
  it('opens when the last key press was a while ago', () => {
    vi.setSystemTime(new Date(2026, 11, 20, 9))
    useTasksStore.setState({ loaded: false })
    render(<Probe />)
    fireEvent.keyDown(window, { key: 'a' })
    vi.setSystemTime(new Date(2026, 11, 20, 9, 5))
    act(() => useTasksStore.setState({ loaded: true }))
    expect(navigate).toHaveBeenCalledWith('/review')
  })
})

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode, useEffect } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { lazyScreens } from '../../src/layout/lazyScreens'

const mounts = vi.fn()
function Hello({ name }: { name: string }) {
  useEffect(() => { mounts() }, [])
  return <p>Hello {name}</p>
}
const settle = () => act(async () => { await Promise.resolve() })

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  mounts.mockClear()
})

describe('lazyScreens', () => {
  it('renders at once when it is already loaded, and loads the file once', async () => {
    const load = vi.fn(async () => ({ Hello }))
    const s = lazyScreens(load)
    const View = s.screen('Hello')
    await Promise.all([s.preload(), s.preload()])
    render(<View name="Ana" />)
    expect(screen.getByText('Hello Ana')).toBeTruthy()
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('opened before that: blank, then "Loading…" when slow, then the screen with its latest props', async () => {
    vi.useFakeTimers()
    let done!: () => void
    const s = lazyScreens(() => new Promise<{ Hello: typeof Hello }>((r) => { done = () => r({ Hello }) }))
    const View = s.screen('Hello')
    const { rerender } = render(<StrictMode><View name="Ana" /></StrictMode>)
    expect(screen.queryByText('Loading…')).toBeNull()
    act(() => { vi.advanceTimersByTime(500) })
    expect(screen.getByText('Loading…')).toBeTruthy()
    rerender(<StrictMode><View name="Ben" /></StrictMode>)
    done()
    await settle()
    expect(screen.getByText('Hello Ben')).toBeTruthy()
    // Props changing later must not remount it: an open editor would lose its state.
    const before = mounts.mock.calls.length
    rerender(<StrictMode><View name="Cy" /></StrictMode>)
    expect(screen.getByText('Hello Cy')).toBeTruthy()
    expect(mounts.mock.calls.length).toBe(before)
  })

  it('says so when the file cannot be loaded, and Try again asks again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const load = vi.fn<() => Promise<{ Hello: typeof Hello }>>().mockRejectedValueOnce(new Error('gone')).mockResolvedValue({ Hello })
    const View = lazyScreens(load).screen('Hello')
    render(<View name="Ana" />)
    await settle()
    expect(screen.getByRole('alert').textContent).toContain('could not be loaded')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await settle()
    expect(screen.getByText('Hello Ana')).toBeTruthy()
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('leaving before it has loaded does nothing', async () => {
    const s = lazyScreens(async () => ({ Hello }))
    const View = s.screen('Hello')
    const { unmount } = render(<View name="Ana" />)
    unmount()
    await settle()
    expect(mounts).not.toHaveBeenCalled()
  })
})

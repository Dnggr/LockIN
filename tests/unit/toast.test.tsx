import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Toaster } from '../../src/ui/Toaster'
import { dismissToast, showToast, TOAST_ACTION_MS, TOAST_MS } from '../../src/ui/toast'

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }) })
afterEach(() => { act(() => dismissToast()); cleanup(); vi.useRealTimers() })

describe('toast with an action', () => {
  it('shows a button that runs the action once and closes the toast', async () => {
    const run = vi.fn()
    render(<Toaster />)
    act(() => showToast('Moved to Trash', { action: { label: 'Undo', run } }))
    expect(screen.getByText('Moved to Trash')).toBeInTheDocument()
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole('button', { name: 'Undo' }))
    expect(run).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Moved to Trash')).toBeNull()
  })

  it('stays about 5 s with an action, 2 s without', () => {
    render(<Toaster />)
    act(() => showToast('Plain'))
    act(() => { vi.advanceTimersByTime(TOAST_MS + 50) })
    expect(screen.queryByText('Plain')).toBeNull()
    act(() => showToast('Done', { action: { label: 'Undo', run: vi.fn() } }))
    act(() => { vi.advanceTimersByTime(TOAST_MS + 50) })
    expect(screen.getByText('Done')).toBeInTheDocument()
    act(() => { vi.advanceTimersByTime(TOAST_ACTION_MS) })
    expect(screen.queryByText('Done')).toBeNull()
  })

  it('a newer toast replaces the old one and its action', () => {
    render(<Toaster />)
    act(() => showToast('First', { action: { label: 'Undo', run: vi.fn() } }))
    act(() => showToast('Second'))
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    expect(screen.getByText('Second')).toBeInTheDocument()
  })

  it('the toast is clickable even though the strip is not', () => {
    render(<Toaster />)
    act(() => showToast('Hi', { action: { label: 'Undo', run: vi.fn() } }))
    expect(screen.getByText('Hi').className).toMatch(/pointer-events-auto/)
  })
})

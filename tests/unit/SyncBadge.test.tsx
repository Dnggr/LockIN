import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SyncBadge } from '../../src/sync/SyncBadge'

afterEach(cleanup)

describe('SyncBadge', () => {
  it.each([
    [{ kind: 'synced' } as const, 'Synced'],
    [{ kind: 'saving' } as const, 'Saving'],
    [{ kind: 'offline' } as const, 'Offline, changes saved on this device'],
    [{ kind: 'error', message: 'm' } as const, 'Sync error'],
  ])('renders %j', (status, label) => {
    render(<SyncBadge status={status} onRetry={() => {}} />)
    expect(screen.getByText(label)).toBeTruthy()
  })
  it('only error has Retry, which calls onRetry', async () => {
    const onRetry = vi.fn()
    const { rerender } = render(<SyncBadge status={{ kind: 'synced' }} onRetry={onRetry} />)
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
    rerender(<SyncBadge status={{ kind: 'error', message: 'm' }} onRetry={onRetry} />)
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})

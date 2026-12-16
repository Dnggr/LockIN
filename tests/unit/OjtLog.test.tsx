import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({
  syncTracker: { run: vi.fn(), notifyPending: vi.fn() },
  isOnline: () => true,
}))

import { OjtLog } from '../../src/templates/OjtLog'
import { useHoursStore } from '../../src/templates/hoursStore'
import type { HoursEntry, HoursLog } from '../../src/templates/ojtModel'
import * as repo from '../../src/templates/hoursRepo'

const log: HoursLog = { id: 'l1', name: 'OJT', targetHours: 486, createdAt: 1, deletedAt: null }
let entries: HoursEntry[] = []
let n = 0

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date(2026, 11, 16, 12, 0, 0))
  entries = []
  n = 0
  useHoursStore.setState({ uid: 'u1', logs: [log], entries: [], loaded: true, serverSynced: true })
  // Simulate the write path: addEntry puts the entry in the store like the listener would.
  vi.spyOn(repo, 'addEntry').mockImplementation((_c, input) => {
    const id = `e${++n}`
    entries = [...entries, { ...input, id, createdAt: n, deletedAt: null }]
    useHoursStore.setState({ entries })
    return id
  })
  vi.spyOn(repo, 'createLog').mockReturnValue('l1')
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('OjtLog', () => {
  it('shows a create form with default name OJT when there is no log', async () => {
    useHoursStore.setState({ logs: [] })
    render(<OjtLog />)
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('OJT')
    await user.type(screen.getByLabelText('Target hours'), '486')
    await user.click(screen.getByRole('button', { name: 'Create log' }))
    expect(repo.createLog).toHaveBeenCalledWith(expect.anything(), { name: 'OJT', targetHours: 486 })
  })

  it('totals the three hand-worked entries', async () => {
    render(<OjtLog />)
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const add = async (date: string, tin: string, tout: string, brk: string) => {
      await user.clear(screen.getByLabelText('Date'))
      await user.type(screen.getByLabelText('Date'), date)
      await user.clear(screen.getByLabelText('Time in'))
      await user.type(screen.getByLabelText('Time in'), tin)
      await user.clear(screen.getByLabelText('Time out'))
      await user.type(screen.getByLabelText('Time out'), tout)
      await user.clear(screen.getByLabelText('Break (min)'))
      await user.type(screen.getByLabelText('Break (min)'), brk)
      await user.click(screen.getByRole('button', { name: 'Add entry' }))
    }
    await add('2026-12-14', '08:00', '17:00', '60')
    await add('2026-12-15', '08:00', '17:30', '60')
    await add('2026-12-15', '18:00', '19:00', '0')
    expect(screen.getByText('Total').parentElement!.textContent).toContain('17.50 h')
    expect(screen.getByText('Remaining').parentElement!.textContent).toContain('468.50 h')
    expect(screen.getByText('Estimated finish').parentElement!.textContent).toContain('Tue, Mar 2')
    const perDay = within(screen.getByRole('region', { name: 'Hours per day' }))
    expect(perDay.getByText('9.50 h')).toBeTruthy()
  })

  it('rejects a break over 600', async () => {
    render(<OjtLog />)
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await user.clear(screen.getByLabelText('Break (min)'))
    await user.type(screen.getByLabelText('Break (min)'), '601')
    await user.click(screen.getByRole('button', { name: 'Add entry' }))
    expect(repo.addEntry).not.toHaveBeenCalled()
  })
})

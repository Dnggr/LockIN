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

  it('shows progress toward the target, capped at 100', () => {
    const e = (id: string, h: number): HoursEntry => ({ id, logId: 'l1', date: '2026-12-14', timeIn: '08:00', timeOut: `${8 + h}:00`.padStart(5, '0'), breakMin: 0, work: '', createdAt: 1, deletedAt: null })
    useHoursStore.setState({ entries: [e('a', 9), e('b', 9)] })
    const { rerender } = render(<OjtLog />)
    const bar = screen.getByRole('progressbar', { name: 'OJT progress' })
    expect(bar).toHaveAttribute('aria-valuenow', '3')
    expect(bar).toHaveAttribute('aria-valuemin', '0')
    expect(bar).toHaveAttribute('aria-valuemax', '100')
    expect(screen.getByText('3% of 486 h')).toBeTruthy()
    useHoursStore.setState({ logs: [{ ...log, targetHours: 10 }] })
    rerender(<OjtLog />)
    expect(screen.getByRole('progressbar', { name: 'OJT progress' })).toHaveAttribute('aria-valuenow', '100')
    expect(screen.getByText('100% of 10 h')).toBeTruthy()
  })

  it('groups entries under one date header with the summed hours', () => {
    const e = (id: string, date: string, tin: string, tout: string, work: string): HoursEntry => ({ id, logId: 'l1', date, timeIn: tin, timeOut: tout, breakMin: 0, work, createdAt: 1, deletedAt: null })
    useHoursStore.setState({ entries: [e('a', '2026-12-15', '08:00', '12:00', 'Morning'), e('b', '2026-12-15', '13:00', '17:00', 'Afternoon'), e('c', '2026-12-14', '08:00', '10:00', '')] })
    render(<OjtLog />)
    const list = within(screen.getByRole('region', { name: 'Hours per day' }))
    expect(list.getAllByText('Tue, Dec 15')).toHaveLength(1)
    expect(list.getByText('8.00 h')).toBeTruthy()
    expect(list.getByText('Mon, Dec 14')).toBeTruthy()
    expect(list.getByText('Morning')).toBeTruthy()
    expect(list.getAllByRole('button', { name: /^Edit entry/ })).toHaveLength(3)
    expect(list.getAllByRole('button', { name: /^Delete entry/ })).toHaveLength(3)
    const text = screen.getByRole('region', { name: 'Hours per day' }).textContent!
    expect(text.indexOf('Tue, Dec 15')).toBeLessThan(text.indexOf('Mon, Dec 14'))
  })

  it('rejects a break over 600', async () => {
    render(<OjtLog />)
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await user.clear(screen.getByLabelText('Break (min)'))
    await user.type(screen.getByLabelText('Break (min)'), '601')
    await user.click(screen.getByRole('button', { name: 'Add entry' }))
    expect(repo.addEntry).not.toHaveBeenCalled()
  })

  const fill = async (user: ReturnType<typeof userEvent.setup>, tin: string, tout: string, brk: string) => {
    await user.type(screen.getByLabelText('Time in'), tin)
    await user.type(screen.getByLabelText('Time out'), tout)
    await user.clear(screen.getByLabelText('Break (min)'))
    await user.type(screen.getByLabelText('Break (min)'), brk)
  }

  it('Time out before Time in asks whether it is an overnight shift before saving (M23)', async () => {
    render(<OjtLog />)
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await fill(user, '17:00', '08:00', '60')
    await user.click(screen.getByRole('button', { name: 'Add entry' }))
    expect(repo.addEntry).not.toHaveBeenCalled()
    expect(screen.getByText('Time out is before time in. Is this an overnight shift?')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Yes, overnight' }))
    expect(repo.addEntry).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(/overnight shift\?/)).toBeNull()
  })

  it('"Fix times" closes the question and saves nothing; changing a time also closes it', async () => {
    render(<OjtLog />)
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await fill(user, '17:00', '08:00', '60')
    await user.click(screen.getByRole('button', { name: 'Add entry' }))
    await user.click(screen.getByRole('button', { name: 'Fix times' }))
    expect(screen.queryByText(/overnight shift\?/)).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Add entry' }))
    expect(screen.getByText(/overnight shift\?/)).toBeTruthy()
    await user.clear(screen.getByLabelText('Time out'))
    await user.type(screen.getByLabelText('Time out'), '18:00')
    expect(screen.queryByText(/overnight shift\?/)).toBeNull()
    expect(repo.addEntry).not.toHaveBeenCalled()
  })

  it('a break longer than the time worked is refused with a message (M23)', async () => {
    render(<OjtLog />)
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await fill(user, '09:00', '10:00', '120')
    expect(screen.getByText('The break is longer than the time worked.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Add entry' })).toBeDisabled()
    await user.clear(screen.getByLabelText('Break (min)'))
    await user.type(screen.getByLabelText('Break (min)'), '30')
    expect(screen.getByRole('button', { name: 'Add entry' })).toBeEnabled()
  })

  it('the date cannot be after today (M12)', async () => {
    render(<OjtLog />)
    expect(screen.getByLabelText('Date')).toHaveAttribute('max', '2026-12-16')
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await fill(user, '08:00', '17:00', '60')
    await user.clear(screen.getByLabelText('Date'))
    await user.type(screen.getByLabelText('Date'), '2026-12-20')
    expect(screen.getByRole('button', { name: 'Add entry' })).toBeDisabled()
  })

  it('editing an entry dated in the future says to pick today or earlier (M12)', async () => {
    const e: HoursEntry = { id: 'f', logId: 'l1', date: '2026-12-20', timeIn: '08:00', timeOut: '17:00', breakMin: 60, work: '', createdAt: 1, deletedAt: null }
    useHoursStore.setState({ entries: [e] })
    render(<OjtLog />)
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await user.click(screen.getByRole('button', { name: /^Edit entry/ }))
    expect(screen.getByText('Pick today or an earlier date.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })
})

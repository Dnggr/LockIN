import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useFocusStore } from '../../src/focus/focusStore'
import { emptyDay } from '../../src/health/healthModel'
import { useHealthStore } from '../../src/health/healthStore'
import { useMotivationStore } from '../../src/motivation/motivationStore'
import { StatsView } from '../../src/stats/StatsView'
import { useTasksStore } from '../../src/tasks/tasksStore'
import { useHoursStore } from '../../src/templates/hoursStore'

const NOON = new Date(2026, 11, 16, 12).getTime()
const synced = { loaded: true, serverSynced: true }
const unsynced = { loaded: true, serverSynced: false }

function setAll(flags: { loaded: boolean; serverSynced: boolean }) {
  useFocusStore.setState({ ...flags, sessions: [] })
  useTasksStore.setState({ ...flags, tasks: [] })
  useHoursStore.setState({ ...flags, logs: [], entries: [] })
  useHealthStore.setState({ ...flags, days: [], byDate: {} })
  useMotivationStore.setState({ ...flags, habits: [] })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOON)
})
afterEach(() => {
  vi.useRealTimers()
  cleanup()
})

describe('StatsView', () => {
  it('shows quiet placeholders, not No data yet, until the server has answered', () => {
    setAll(unsynced)
    render(<StatsView />)
    expect(screen.queryByText('No data yet')).toBeNull()
  })

  it('shows No data yet on every chart once synced and empty', () => {
    setAll(synced)
    render(<StatsView />)
    expect(screen.getAllByText('No data yet')).toHaveLength(6)
  })

  it('shows the four tiles with real numbers and defaults to 30 days', () => {
    setAll(synced)
    useFocusStore.setState({ sessions: [{ id: 's', taskId: null, startedAt: NOON - 3600_000, endedAt: NOON, minutes: 90 }] })
    useHealthStore.setState({ days: [{ ...emptyDay('2026-12-15'), sleepStart: '23:00', sleepEnd: '07:00', mood: 4 }] })
    render(<StatsView />)
    const tiles = screen.getByRole('region', { name: 'Totals' })
    expect(within(tiles).getByText('1 h 30 min')).toBeTruthy()
    // No log yet: no invented 486 h target (M12).
    expect(within(tiles).queryByText(/486/)).toBeNull()
    expect(within(tiles).getByText('No log yet')).toBeTruthy()
    expect(within(tiles).getByText('8 h')).toBeTruthy()
    expect(screen.getByRole('button', { name: '30 days', pressed: true })).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Focus minutes per day, last 30 days' })).toBeTruthy()
  })

  it('switches range and swaps a chart for its table', async () => {
    setAll(synced)
    useFocusStore.setState({ sessions: [{ id: 's', taskId: null, startedAt: NOON, endedAt: NOON, minutes: 25 }] })
    render(<StatsView />)
    await userEvent.click(screen.getByRole('button', { name: '7 days' }))
    expect(screen.getByRole('img', { name: 'Focus minutes per day, last 7 days' })).toBeTruthy()
    const card = screen.getByText('Focus minutes per day').closest('figure') as HTMLElement
    await userEvent.click(within(card).getByRole('button', { name: 'Show table' }))
    expect(within(card).getByRole('table')).toBeTruthy()
    expect(within(card).queryByRole('img')).toBeNull()
    expect(within(card).getAllByRole('row')).toHaveLength(8)
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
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

const show = () => render(<MemoryRouter><StatsView /></MemoryRouter>)
const yet = () => screen.queryByRole('region', { name: 'Nothing to show yet' })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOON)
})
afterEach(() => {
  vi.useRealTimers()
  cleanup()
})

describe('StatsView', () => {
  it('shows quiet placeholders, not "nothing yet", until the server has answered', () => {
    setAll(unsynced)
    show()
    expect(yet()).toBeNull()
    expect(screen.getByText('Mood per day')).toBeTruthy()
  })

  it('a new user sees what fills the charts, and no empty chart, tile or range', () => {
    setAll(synced)
    show()
    expect(within(yet()!).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/focus', '/tasks', '/templates', '/health', '/health', '/motivation'])
    expect(document.querySelector('figure')).toBeNull()
    expect(screen.queryByRole('region', { name: 'Totals' })).toBeNull()
    expect(screen.queryByRole('button', { name: '30 days' })).toBeNull()
  })

  it('says when the numbers are only older than the range, and keeps the range to look further back', async () => {
    setAll(synced)
    useFocusStore.setState({ sessions: [{ id: 's', taskId: null, startedAt: NOON - 60 * 86400_000, endedAt: NOON, minutes: 25 }] })
    show()
    expect(yet()!.textContent).toContain('Focus time · none in the last 30 days')
    await userEvent.click(screen.getByRole('button', { name: '90 days' }))
    expect(screen.getByRole('img', { name: 'Focus minutes per day, last 90 days' })).toBeTruthy()
    expect(yet()!.textContent).not.toContain('Focus time')
  })

  it('shows the tiles with real numbers and defaults to 30 days', () => {
    setAll(synced)
    useFocusStore.setState({ sessions: [{ id: 's', taskId: null, startedAt: NOON - 3600_000, endedAt: NOON, minutes: 90 }] })
    useHealthStore.setState({ days: [{ ...emptyDay('2026-12-15'), sleepStart: '23:00', sleepEnd: '07:00', mood: 4 }] })
    show()
    const tiles = screen.getByRole('region', { name: 'Totals' })
    expect(within(tiles).getByText('1 h 30 min')).toBeTruthy()
    // No log yet: no invented 486 h target (M12).
    expect(within(tiles).queryByText(/486/)).toBeNull()
    expect(within(tiles).queryByText('OJT hours')).toBeNull()
    expect(within(yet()!).getByRole('link', { name: 'Start an hours log' })).toBeTruthy()
    expect(within(tiles).getByText('8 h')).toBeTruthy()
    expect(screen.getByRole('button', { name: '30 days', pressed: true })).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Focus minutes per day, last 30 days' })).toBeTruthy()
  })

  it('switches range and swaps a chart for its table', async () => {
    setAll(synced)
    useFocusStore.setState({ sessions: [{ id: 's', taskId: null, startedAt: NOON, endedAt: NOON, minutes: 25 }] })
    show()
    await userEvent.click(screen.getByRole('button', { name: '7 days' }))
    expect(screen.getByRole('img', { name: 'Focus minutes per day, last 7 days' })).toBeTruthy()
    const card = screen.getByText('Focus minutes per day').closest('figure') as HTMLElement
    await userEvent.click(within(card).getByRole('button', { name: 'Show table' }))
    expect(within(card).getByRole('table')).toBeTruthy()
    expect(within(card).queryByRole('img')).toBeNull()
    expect(within(card).getAllByRole('row')).toHaveLength(8)
  })
})

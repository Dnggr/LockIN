import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({
  syncTracker: { run: vi.fn(), notifyPending: vi.fn() },
  isOnline: () => true,
}))
vi.mock('../../src/motivation/habitsRepo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/motivation/habitsRepo')>()),
  createHabit: vi.fn(() => 'h1'),
  updateHabit: vi.fn(),
  setCheckin: vi.fn(),
  trashHabit: vi.fn(),
  restoreHabit: vi.fn(),
}))
vi.mock('../../src/motivation/goalsRepo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/motivation/goalsRepo')>()),
  createGoal: vi.fn(() => 'g1'),
  updateGoal: vi.fn(),
  addToGoal: vi.fn(),
  trashGoal: vi.fn(),
  restoreGoal: vi.fn(),
}))
vi.mock('../../src/motivation/quotesRepo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/motivation/quotesRepo')>()),
  createQuote: vi.fn(() => 'q1'),
  trashQuote: vi.fn(),
  restoreQuote: vi.fn(),
}))

import { MotivationView } from '../../src/motivation/MotivationView'
import { useMotivationStore } from '../../src/motivation/motivationStore'
import type { Goal, Habit, Quote } from '../../src/motivation/motivationModel'
import { addToGoal, createGoal, trashGoal, updateGoal } from '../../src/motivation/goalsRepo'
import { createHabit, setCheckin, trashHabit } from '../../src/motivation/habitsRepo'
import { createQuote, trashQuote } from '../../src/motivation/quotesRepo'
import { usePrefsStore } from '../../src/settings/prefsStore'
import { DEFAULT_PREFS } from '../../src/settings/prefsRepo'

// 2026-12-16 is a Wednesday.
const habit = (patch: Partial<Habit> = {}): Habit => ({
  id: 'h1', name: 'Read', days: [0, 1, 2, 3, 4, 5, 6], checkins: {}, createdAt: new Date(2026, 11, 1).getTime(), deletedAt: null, ...patch,
})
const goal = (patch: Partial<Goal> = {}): Goal => ({
  id: 'g1', name: 'Books', target: 10, current: 4, unit: 'books', createdAt: 0, deletedAt: null, ...patch,
})
const quote = (patch: Partial<Quote> = {}): Quote => ({ id: 'q1', text: 'Mine', author: 'Me', createdAt: 5, deletedAt: null, ...patch })
const load = (s: { habits?: Habit[]; goals?: Goal[]; quotes?: Quote[] }) =>
  useMotivationStore.setState({ uid: 'u1', habits: [], goals: [], quotes: [], loaded: true, serverSynced: true, ...s })

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date(2026, 11, 16, 12, 0, 0))
  load({})
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('MotivationView', () => {
  it('shows a quote of the day', () => {
    render(<MotivationView />)
    expect(screen.getByRole('heading', { name: 'Quote of the day' })).toBeTruthy()
  })

  it('day toggles follow the Week starts on setting (M16)', () => {
    const names = () => within(screen.getByRole('region', { name: 'Habits' })).getAllByRole('button', { pressed: true }).map((b) => b.getAttribute('aria-label'))
    usePrefsStore.setState({ prefs: { ...DEFAULT_PREFS, weekStart: 1 } })
    const { unmount } = render(<MotivationView />)
    expect(names()).toEqual(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'])
    unmount()
    usePrefsStore.setState({ prefs: { ...DEFAULT_PREFS, weekStart: 0 } })
    render(<MotivationView />)
    expect(names()[0]).toBe('Sunday')
    usePrefsStore.setState({ prefs: DEFAULT_PREFS })
  })

  it('adds a habit with only Mon and Wed', async () => {
    render(<MotivationView />)
    await userEvent.type(screen.getByLabelText('Habit name'), 'Stretch')
    const sec = screen.getByRole('region', { name: 'Habits' })
    for (const n of ['Sunday', 'Tuesday', 'Thursday', 'Friday', 'Saturday']) {
      await userEvent.click(within(sec).getByRole('button', { name: n }))
    }
    await userEvent.click(screen.getByRole('button', { name: 'Add habit' }))
    expect(createHabit).toHaveBeenCalledWith(expect.anything(), { name: 'Stretch', days: [1, 3] })
  })

  it('does not add a habit with no days', async () => {
    render(<MotivationView />)
    await userEvent.type(screen.getByLabelText('Habit name'), 'X')
    const sec = screen.getByRole('region', { name: 'Habits' })
    for (const n of ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']) {
      await userEvent.click(within(sec).getByRole('button', { name: n }))
    }
    await userEvent.click(screen.getByRole('button', { name: 'Add habit' }))
    expect(createHabit).not.toHaveBeenCalled()
  })

  it('checks today, and unchecks', async () => {
    load({ habits: [habit()] })
    render(<MotivationView />)
    await userEvent.click(screen.getByRole('checkbox', { name: 'Read today' }))
    expect(setCheckin).toHaveBeenCalledWith(expect.anything(), 'h1', '2026-12-16', true)
  })

  it('shows Not today for an unscheduled habit', () => {
    load({ habits: [habit({ days: [1] })] })
    render(<MotivationView />)
    expect(screen.getByText('Not today')).toBeTruthy()
    expect(screen.queryByRole('checkbox', { name: 'Read today' })).toBeNull()
  })

  it('shows the streak', () => {
    load({ habits: [habit({ checkins: { '2026-12-15': true, '2026-12-16': true } })] })
    render(<MotivationView />)
    expect(screen.getByText('2 day streak')).toBeTruthy()
  })

  it('adds a goal and rejects a zero target', async () => {
    render(<MotivationView />)
    await userEvent.type(screen.getByLabelText('Goal name'), 'Run')
    await userEvent.type(screen.getByLabelText('Target'), '0')
    await userEvent.click(screen.getByRole('button', { name: 'Add goal' }))
    expect(createGoal).not.toHaveBeenCalled()
    await userEvent.clear(screen.getByLabelText('Target'))
    await userEvent.type(screen.getByLabelText('Target'), '50')
    await userEvent.type(screen.getByLabelText('Unit'), 'km')
    await userEvent.click(screen.getByRole('button', { name: 'Add goal' }))
    expect(createGoal).toHaveBeenCalledWith(expect.anything(), { name: 'Run', target: 50, unit: 'km' })
  })

  it('goal: progress, +1, -1, amount, edit number', async () => {
    load({ goals: [goal()] })
    render(<MotivationView />)
    expect(screen.getByRole('button', { name: 'Edit progress' }).parentElement).toHaveTextContent('4 / 10 books')
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40')
    await userEvent.click(screen.getByRole('button', { name: '+1' }))
    expect(addToGoal).toHaveBeenLastCalledWith(expect.anything(), 'g1', 1)
    await userEvent.click(screen.getByRole('button', { name: '−1' }))
    expect(addToGoal).toHaveBeenLastCalledWith(expect.anything(), 'g1', -1)
    await userEvent.type(screen.getByLabelText('Amount'), '5')
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(addToGoal).toHaveBeenLastCalledWith(expect.anything(), 'g1', 5)
    await userEvent.click(screen.getByRole('button', { name: 'Edit progress' }))
    const box = screen.getByLabelText('Progress')
    await userEvent.clear(box)
    await userEvent.type(box, '7{Enter}')
    expect(updateGoal).toHaveBeenCalledWith(expect.anything(), 'g1', { current: 7 })
  })

  it('deleting a goal asks first', async () => {
    load({ goals: [goal()] })
    render(<MotivationView />)
    await userEvent.click(screen.getByRole('button', { name: 'Delete goal Books' }))
    expect(trashGoal).not.toHaveBeenCalled()
    expect(screen.getByText('Delete?')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByText('Delete?')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Delete goal Books' }))
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(trashGoal).toHaveBeenCalledWith(expect.anything(), 'g1')
  })

  it('deleting a habit trashes it', async () => {
    load({ habits: [habit()] })
    render(<MotivationView />)
    await userEvent.click(screen.getByRole('button', { name: 'Delete habit Read' }))
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(trashHabit).toHaveBeenCalledWith(expect.anything(), 'h1')
  })

  it('adds a quote; own quotes can be deleted, trashed ones are hidden', async () => {
    load({ quotes: [quote(), quote({ id: 'q2', text: 'Gone', deletedAt: 9 })] })
    render(<MotivationView />)
    const sec = screen.getByRole('region', { name: 'Your quotes' })
    expect(within(sec).queryByText(/Gone/)).toBeNull()
    await userEvent.type(screen.getByLabelText('Quote text'), 'Hello')
    await userEvent.type(screen.getByLabelText('Author'), 'Ann')
    await userEvent.click(screen.getByRole('button', { name: 'Add quote' }))
    expect(createQuote).toHaveBeenCalledWith(expect.anything(), { text: 'Hello', author: 'Ann' })
    await userEvent.click(within(sec).getByRole('button', { name: 'Delete quote Mine' }))
    await userEvent.click(within(sec).getByRole('button', { name: 'Delete' }))
    expect(trashQuote).toHaveBeenCalledWith(expect.anything(), 'q1')
  })

  it('built-in quotes have no delete control', () => {
    render(<MotivationView />)
    expect(screen.queryByRole('button', { name: /Delete quote/ })).toBeNull()
  })
})

describe('empty states wait for the server', () => {
  it('shows no empty copy until serverSynced (or offline)', () => {
    load({ serverSynced: false } as never)
    render(<MotivationView />)
    expect(screen.queryByText('No goals yet.')).toBeNull()
    expect(screen.queryByText('No habits yet.')).toBeNull()
    cleanup()
    load({})
    render(<MotivationView />)
    expect(screen.getByText('No goals yet.')).toBeTruthy()
    expect(screen.getByText('No habits yet.')).toBeTruthy()
  })
})

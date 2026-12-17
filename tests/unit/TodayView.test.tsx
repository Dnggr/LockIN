import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { isOnline } from '../../src/sync/index'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({
  syncTracker: { run: vi.fn(), notifyPending: vi.fn() },
  isOnline: vi.fn(() => true),
}))
vi.mock('../../src/notes/pagesRepo', () => ({
  createPage: vi.fn(),
  listenLocalPages: vi.fn(),
  listenRemoteChanges: vi.fn(),
}))
vi.mock('../../src/tasks/tasksRepo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/tasks/tasksRepo')>()),
  createTask: vi.fn(() => 'new'),
}))
vi.mock('../../src/health/healthRepo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/health/healthRepo')>()),
  addWater: vi.fn(),
  setMood: vi.fn(),
}))
vi.mock('../../src/motivation/habitsRepo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/motivation/habitsRepo')>()),
  setCheckin: vi.fn(),
}))

import { TodayView } from '../../src/today/TodayView'
import { createPage } from '../../src/notes/pagesRepo'
import { createTask } from '../../src/tasks/tasksRepo'
import { usePagesStore } from '../../src/notes/pagesStore'
import type { Page } from '../../src/notes/pageModel'
import { useTasksStore } from '../../src/tasks/tasksStore'
import type { Task } from '../../src/tasks/taskModel'
import { useHealthStore } from '../../src/health/healthStore'
import { emptyDay } from '../../src/health/healthModel'
import { addWater } from '../../src/health/healthRepo'
import { useMotivationStore } from '../../src/motivation/motivationStore'
import type { Goal, Habit } from '../../src/motivation/motivationModel'
import { usePrefsStore } from '../../src/settings/prefsStore'
import { useTimerStore } from '../../src/focus/timerStore'
import { useHoursStore } from '../../src/templates/hoursStore'
import type { HoursEntry } from '../../src/templates/ojtModel'

// 2026-12-16 is a Wednesday (day 3).
const task = (id: string, patch: Partial<Task> = {}): Task => ({
  id, title: id, notes: '', priority: 0, deadline: null, targetDate: null, estimateMin: null, limitMin: null,
  actualMin: null, status: 'open', reminderAt: null, repeat: 'none', pageId: null, seriesId: null,
  completedAt: null, updatedAt: 0, syncedAt: null, deletedAt: null, ...patch,
})
const habit = (id: string, name: string, days: number[]): Habit => ({
  id, name, days, checkins: {}, createdAt: new Date(2026, 11, 1).getTime(), deletedAt: null,
})
const goal: Goal = { id: 'g1', name: 'Books', target: 10, current: 4, unit: 'books', createdAt: 0, deletedAt: null }
const page = (id: string, patch: Partial<Page> = {}): Page => ({
  id, title: id, content: '', parentId: null, order: 0, updatedAt: 0, syncedAt: null, deletedAt: null, ...patch,
})
const show = () => render(<MemoryRouter><TodayView /></MemoryRouter>)

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date(2026, 11, 16, 12, 0, 0))
  usePagesStore.setState({ uid: 'u1', loaded: true, pages: [], serverSynced: true })
  useTasksStore.setState({
    uid: 'u1', loaded: true, serverSynced: true,
    tasks: [
      task('Send email', { deadline: '2026-12-16' }),
      task('Later', { deadline: '2026-12-20' }),
      task('Finished', { deadline: '2026-12-16', status: 'done', completedAt: 1 }),
    ],
  })
  useHealthStore.setState({ uid: 'u1', days: [], byDate: {}, loaded: true })
  useMotivationStore.setState({
    uid: 'u1', loaded: true, serverSynced: true, quotes: [], goals: [goal],
    habits: [habit('h1', 'Read', [0, 1, 2, 3, 4, 5, 6]), habit('h2', 'Swim', [1, 5])],
  })
  usePrefsStore.setState({ uid: 'u1', prefs: { parkinsonPct: 75, weekStart: 1, waterGoal: 8, journalTemplate: 'blank' } })
  useTimerStore.setState({ timer: null })
  useHoursStore.setState({ uid: 'u1', logs: [], entries: [], loaded: true, serverSynced: true })
})
afterEach(() => {
  vi.mocked(isOnline).mockReturnValue(true)
  cleanup()
  vi.useRealTimers()
})

describe('TodayView', () => {
  it('shows the date, the quote, today\'s open tasks with Start, and only habits scheduled today', () => {
    show()
    expect(screen.getByRole('heading', { level: 1, name: 'Wednesday, Dec 16' })).toBeTruthy()
    expect(screen.getByRole('figure')).toBeTruthy()

    const tasks = screen.getByRole('region', { name: 'Tasks' })
    const row = within(tasks).getByRole('listitem', { name: 'Send email' })
    expect(within(row).getByRole('button', { name: 'Start' })).toBeTruthy()
    expect(within(tasks).queryByText('Later')).toBeNull()
    expect(within(tasks).queryByText('Finished')).toBeNull()

    const habits = screen.getByRole('region', { name: 'Habits' })
    expect(within(habits).getByText('Read')).toBeTruthy()
    expect(within(habits).queryByText('Swim')).toBeNull()

    expect(within(screen.getByRole('region', { name: 'Goals' })).getByText('4 / 10 books')).toBeTruthy()
  })

  it('empty Sleep, Habits and Goals link to where you fill them in', () => {
    useMotivationStore.setState({ goals: [], habits: [] })
    show()
    const sleep = within(screen.getByRole('region', { name: 'Health' }))
    expect(sleep.getByText(/^Not logged/).textContent).toBe('Not logged · Log sleep')
    expect(sleep.getByText(/^Not logged/)).toHaveClass('text-neutral-500')
    expect(sleep.getByRole('link', { name: 'Log sleep' })).toHaveAttribute('href', '/health')
    const habits = within(screen.getByRole('region', { name: 'Habits' }))
    expect(habits.getByText(/^No habits today\./).textContent).toBe('No habits today. Add one')
    expect(habits.getByRole('link', { name: 'Add one' })).toHaveAttribute('href', '/motivation')
    const goals = within(screen.getByRole('region', { name: 'Goals' }))
    expect(goals.getByText(/^No goals yet\./).textContent).toBe('No goals yet. Add one')
    expect(goals.getByRole('link', { name: 'Add one' })).toHaveAttribute('href', '/motivation')
  })

  it('section headings link to the full pages', () => {
    show()
    const link = (region: string) => within(screen.getByRole('region', { name: region })).getByRole('heading').querySelector('a')
    expect(link('Tasks')).toHaveAttribute('href', '/tasks')
    expect(link('Health')).toHaveAttribute('href', '/health')
    expect(link('Habits')).toHaveAttribute('href', '/motivation')
    expect(link('Goals')).toHaveAttribute('href', '/motivation')
  })

  it('shows water, last night\'s sleep and mood buttons for today', async () => {
    useHealthStore.setState({
      byDate: { '2026-12-16': { ...emptyDay('2026-12-16'), water: 3, sleepStart: '23:30', sleepEnd: '07:00' } },
    })
    show()
    const health = screen.getByRole('region', { name: 'Health' })
    expect(within(health).getByText('3 / 8')).toBeTruthy()
    expect(within(health).getByText('7.5 h')).toBeTruthy()
    expect(within(health).getByRole('button', { name: 'Good' })).toBeTruthy()
    await userEvent.click(within(health).getByRole('button', { name: 'Add a glass' }))
    expect(addWater).toHaveBeenCalledWith(expect.anything(), '2026-12-16', 1)
  })

  it('moves to the next day after midnight', async () => {
    vi.setSystemTime(new Date(2026, 11, 16, 23, 59, 30))
    show()
    expect(screen.getByRole('heading', { level: 1, name: 'Wednesday, Dec 16' })).toBeTruthy()
    await act(async () => { vi.setSystemTime(new Date(2026, 11, 17, 0, 0, 10)); vi.advanceTimersByTime(60_000) })
    expect(screen.getByRole('heading', { level: 1, name: 'Thursday, Dec 17' })).toBeTruthy()
    await userEvent.click(within(screen.getByRole('region', { name: 'Health' })).getByRole('button', { name: 'Add a glass' }))
    expect(addWater).toHaveBeenLastCalledWith(expect.anything(), '2026-12-17', 1)
  })
})

describe('QuickNote', () => {
  it('a leading "t " makes a task with the same quick-add rules, not a note (M10)', async () => {
    show()
    await userEvent.type(screen.getByLabelText('Quick note'), 't call the plumber tomorrow 9am{Enter}')
    expect(createPage).not.toHaveBeenCalled()
    expect(vi.mocked(createTask).mock.calls[0][1]).toMatchObject({ title: 'call the plumber', targetDate: '2026-12-17' })
    expect(screen.getByText('Added to Tasks · Tomorrow')).toBeTruthy()
  })

  it('a note that merely starts with t stays a note', async () => {
    show()
    await userEvent.type(screen.getByLabelText('Quick note'), 'tea with Ana{Enter}')
    expect(createTask).not.toHaveBeenCalled()
    expect(createPage).toHaveBeenCalled()
  })

  it('creates the Quick notes root page, then the note under it', async () => {
    vi.mocked(createPage).mockReturnValueOnce('qn').mockReturnValueOnce('note')
    usePagesStore.setState({ pages: [page('Work', { order: 1000 }), page('Quick notes', { order: 500, deletedAt: 1 })] })
    show()
    await userEvent.type(screen.getByLabelText('Quick note'), 'Call Ana{Enter}')
    expect(createPage).toHaveBeenCalledTimes(2)
    expect(vi.mocked(createPage).mock.calls[0][1]).toEqual({ parentId: null, order: 2000, title: 'Quick notes' })
    expect(vi.mocked(createPage).mock.calls[1][1]).toEqual({ parentId: 'qn', order: 1000, title: 'Call Ana' })
    expect(screen.getByText('Added to Quick notes')).toBeTruthy()
    expect(screen.getByLabelText('Quick note')).toHaveValue('')
    await act(async () => { vi.advanceTimersByTime(3000) })
    expect(screen.queryByText('Added to Quick notes')).toBeNull()
  })

  it('adds under an existing live root Quick notes page, after its last child', async () => {
    usePagesStore.setState({
      pages: [
        page('qn', { title: 'Quick notes', order: 1000 }),
        page('old', { title: 'Old idea', parentId: 'qn', order: 3000 }),
        page('nested', { title: 'Quick notes', parentId: 'old', order: 1000 }),
      ],
    })
    show()
    await userEvent.type(screen.getByLabelText('Quick note'), 'Call Ana{Enter}')
    expect(createPage).toHaveBeenCalledTimes(1)
    expect(vi.mocked(createPage).mock.calls[0][1]).toEqual({ parentId: 'qn', order: 4000, title: 'Call Ana' })
  })

  it('ignores blank text and cuts the title to 1000 characters', async () => {
    usePagesStore.setState({ pages: [page('qn', { title: 'Quick notes' })] })
    show()
    const input = screen.getByLabelText('Quick note')
    await userEvent.type(input, '   {Enter}')
    expect(createPage).not.toHaveBeenCalled()
    await userEvent.clear(input)
    await act(async () => {
      // A long paste: typing 1200 characters one by one would be slow.
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      set.call(input, 'x'.repeat(1200))
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await userEvent.type(input, '{Enter}')
    expect(vi.mocked(createPage).mock.calls[0][1].title).toHaveLength(1000)
  })
})

describe('TodayView empty states', () => {
  it('hides "No habits today." and "No goals yet." before the server answers', () => {
    show()
    cleanup()
    useMotivationStore.setState({ goals: [], habits: [], serverSynced: false })
    show()
    expect(screen.queryByText('No habits today.')).toBeNull()
    expect(screen.queryByText('No goals yet.')).toBeNull()
    cleanup()
    useMotivationStore.setState({ serverSynced: true })
    show()
    expect(screen.getByText('No habits today.')).toBeTruthy()
    expect(screen.getByText('No goals yet.')).toBeTruthy()
  })

  it('with habits but none scheduled today it says "No habits today." without an Add link', () => {
    useMotivationStore.setState({ habits: [habit('h2', 'Swim', [1, 5])] })
    show()
    const habits = within(screen.getByRole('region', { name: 'Habits' }))
    expect(habits.getByText('No habits today.')).toBeTruthy()
    expect(habits.queryByRole('link', { name: 'Add one' })).toBeNull()
  })

  it('with no tasks today it says so and links to Tasks, but only once the server answered', () => {
    useTasksStore.setState({ tasks: [], serverSynced: false })
    show()
    expect(screen.queryByText('Nothing due today.')).toBeNull()
    cleanup()
    useTasksStore.setState({ serverSynced: true })
    show()
    expect(screen.getByText('Nothing due today.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Open Tasks' })).toHaveAttribute('href', '/tasks')
    expect(screen.queryByText('No tasks')).toBeNull()
  })
})

describe('TodayView desktop layout (S6)', () => {
  it('puts Tasks | Health and Habits | Goals in a two-column grid from md up', () => {
    show()
    const grid = screen.getByRole('region', { name: 'Tasks' }).parentElement!
    expect(grid.className).toContain('md:grid-cols-2')
    for (const name of ['Health', 'Habits', 'Goals']) {
      expect(screen.getByRole('region', { name }).parentElement).toBe(grid)
    }
    expect(grid.contains(screen.getByLabelText('Quick note'))).toBe(false) // full width below the grid
    expect(grid.className).toContain('grid')
  })
})

describe('TodayView OJT row', () => {
  const e = (id: string, h: number): HoursEntry => ({ id, logId: 'l1', date: '2026-12-14', timeIn: '08:00', timeOut: `${8 + Math.floor(h)}:${h % 1 ? '30' : '00'}`.padStart(5, '0'), breakMin: 0, work: '', createdAt: 1, deletedAt: null })
  it('shows OJT progress in Goals only when a live log exists', () => {
    show()
    expect(within(screen.getByRole('region', { name: 'Goals' })).queryByText('OJT')).toBeNull()
    cleanup()
    useHoursStore.setState({
      logs: [{ id: 'l1', name: 'OJT', targetHours: 486, createdAt: 1, deletedAt: null }],
      entries: [e('a', 9), e('b', 8.5)],
    })
    show()
    const goals = within(screen.getByRole('region', { name: 'Goals' }))
    expect(goals.getByText('OJT')).toBeTruthy()
    expect(goals.getByText('17.50 / 486 h')).toBeTruthy()
    expect(goals.getByRole('progressbar', { name: 'OJT progress' })).toBeTruthy()
    cleanup()
    useHoursStore.setState({ logs: [{ id: 'l1', name: 'OJT', targetHours: 486, createdAt: 1, deletedAt: 5 }] })
    show()
    expect(within(screen.getByRole('region', { name: 'Goals' })).queryByText('OJT')).toBeNull()
  })

  it('labels the row OJT whatever the log is named', () => {
    useHoursStore.setState({ logs: [{ id: 'l1', name: 'Hospital rotation', targetHours: 486, createdAt: 1, deletedAt: null }] })
    show()
    const goals = within(screen.getByRole('region', { name: 'Goals' }))
    expect(goals.getByText('OJT')).toBeTruthy()
    expect(goals.queryByText('Hospital rotation')).toBeNull()
  })

  it('does not flash "No goals yet." while the hours store has not loaded', () => {
    useMotivationStore.setState({ goals: [] })
    useHoursStore.setState({ loaded: false, serverSynced: false })
    show()
    expect(screen.queryByText('No goals yet.')).toBeNull()
    cleanup()
    useHoursStore.setState({ loaded: true, serverSynced: true })
    show()
    expect(screen.getByText('No goals yet.')).toBeTruthy()
  })

  it('offline with zero tasks (cache loaded) says "Nothing due today." without waiting', () => {
    vi.mocked(isOnline).mockReturnValue(false)
    useTasksStore.setState({ tasks: [], serverSynced: false })
    show()
    expect(screen.getByText('Nothing due today.')).toBeTruthy()
  })
})

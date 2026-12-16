import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({
  syncTracker: { run: vi.fn(), notifyPending: vi.fn() },
  isOnline: () => true,
}))
vi.mock('../../src/notes/pagesRepo', () => ({
  createPage: vi.fn(),
  listenLocalPages: vi.fn(),
  listenRemoteChanges: vi.fn(),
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
  usePrefsStore.setState({ uid: 'u1', prefs: { parkinsonPct: 75, weekStart: 1, waterGoal: 8 } })
  useTimerStore.setState({ timer: null })
})
afterEach(() => {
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

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({
  syncTracker: { run: vi.fn(), notifyPending: vi.fn() },
  isOnline: vi.fn(() => true),
}))
vi.mock('../../src/motivation/habitsRepo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/motivation/habitsRepo')>()),
  restoreHabit: vi.fn(),
}))
vi.mock('../../src/motivation/goalsRepo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/motivation/goalsRepo')>()),
  restoreGoal: vi.fn(),
}))
vi.mock('../../src/motivation/quotesRepo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/motivation/quotesRepo')>()),
  restoreQuote: vi.fn(),
}))
vi.mock('../../src/templates/templatesRepo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/templates/templatesRepo')>()),
  restoreTemplate: vi.fn(),
}))

vi.mock('../../src/calendar/eventsRepo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/calendar/eventsRepo')>()),
  restoreEvents: vi.fn(),
}))
vi.mock('../../src/trash/purgeRepo', () => ({ deleteForever: vi.fn(() => Promise.resolve()) }))

import { restoreEvents } from '../../src/calendar/eventsRepo'
import { useEventsStore } from '../../src/calendar/eventsStore'
import { calEvent } from './calEvent'
import { isOnline } from '../../src/sync/index'
import { deleteForever } from '../../src/trash/purgeRepo'
import { usePagesStore } from '../../src/notes/pagesStore'
import { useTasksStore } from '../../src/tasks/tasksStore'
import { TrashView } from '../../src/notes/TrashView'
import { useMotivationStore } from '../../src/motivation/motivationStore'
import { restoreGoal } from '../../src/motivation/goalsRepo'
import { restoreHabit } from '../../src/motivation/habitsRepo'
import { restoreQuote } from '../../src/motivation/quotesRepo'
import { restoreTemplate } from '../../src/templates/templatesRepo'
import { useTemplatesStore } from '../../src/templates/templatesStore'

const d = new Date(2026, 11, 3, 10).getTime()
beforeEach(() => {
  vi.clearAllMocks()
  useTemplatesStore.setState({
    uid: 'u1', loaded: true,
    templates: [
      { id: 't1', name: 'Gone template', content: '', createdAt: 0, deletedAt: d },
      { id: 't2', name: 'Live template', content: '', createdAt: 0, deletedAt: null },
    ],
  })
  useMotivationStore.setState({
    uid: 'u1', loaded: true,
    habits: [
      { id: 'h1', name: 'Gone habit', days: [1], checkins: {}, createdAt: 0, deletedAt: d },
      { id: 'h2', name: 'Live habit', days: [1], checkins: {}, createdAt: 0, deletedAt: null },
    ],
    goals: [{ id: 'g1', name: 'Gone goal', target: 5, current: 0, unit: '', createdAt: 0, deletedAt: d }],
    quotes: [{ id: 'q1', text: 'Gone quote', author: 'A', createdAt: 0, deletedAt: d }],
  })
})
afterEach(cleanup)

describe('TrashView habits, goals, quotes and templates', () => {
  it('lists trashed items only and restores each kind', async () => {
    render(<TrashView />)
    const sec = screen.getByRole('region', { name: 'Habits, goals, quotes and templates' })
    expect(within(sec).queryByText('Live habit')).toBeNull()
    expect(sec).toHaveTextContent(`deleted ${new Date(d).toLocaleDateString()}`)
    const row = (t: string) => within(sec).getByText(t).closest('li')!
    await userEvent.click(within(row('Gone habit')).getByRole('button', { name: 'Restore' }))
    expect(restoreHabit).toHaveBeenCalledWith(expect.anything(), 'h1')
    await userEvent.click(within(row('Gone goal')).getByRole('button', { name: 'Restore' }))
    expect(restoreGoal).toHaveBeenCalledWith(expect.anything(), 'g1')
    await userEvent.click(within(row('Gone quote')).getByRole('button', { name: 'Restore' }))
    expect(restoreQuote).toHaveBeenCalledWith(expect.anything(), 'q1')
    expect(within(sec).queryByText('Live template')).toBeNull()
    await userEvent.click(within(row('Gone template')).getByRole('button', { name: 'Restore' }))
    expect(restoreTemplate).toHaveBeenCalledWith(expect.anything(), 't1')
  })

  it('a trashed note says how many subpages went with it', () => {
    const pg = (id: string, parentId: string | null, deletedAt: number | null) => ({ id, title: id, content: '', parentId, order: 1, updatedAt: 0, syncedAt: null, deletedAt })
    usePagesStore.setState({ pages: [pg('parent', null, d), pg('kid', 'parent', d), pg('kid2', 'parent', d), pg('alone', null, d)] })
    render(<TrashView />)
    expect(screen.getByText('parent').closest('li')).toHaveTextContent('with 2 subpages')
    expect(screen.getByText('alone').closest('li')).not.toHaveTextContent('subpage')
    usePagesStore.setState({ pages: [] })
  })

  it('hides a next occurrence that Undo trashed, but lists one the user trashed', () => {
    const t = (id: string, patch: object) => ({
      id, title: id, notes: '', priority: 0, deadline: null, targetDate: null, estimateMin: null, limitMin: null, actualMin: null,
      status: 'open', reminderAt: null, repeat: 'none', pageId: null, seriesId: null, completedAt: null, updatedAt: 0, syncedAt: null,
      deletedAt: d, ...patch,
    })
    useMotivationStore.setState({ habits: [], goals: [], quotes: [] })
    useTemplatesStore.setState({ templates: [] })
    useTasksStore.setState({ tasks: [t('Mine', {}), t('Auto', { undoTrashed: true })] as never })
    render(<TrashView />)
    expect(screen.getByText('Mine')).toBeTruthy()
    expect(screen.queryByText('Auto')).toBeNull()
    useTasksStore.setState({ tasks: [] })
  })

  it('is empty when nothing is trashed', () => {
    useMotivationStore.setState({ habits: [], goals: [], quotes: [] })
    useTemplatesStore.setState({ templates: [] })
    render(<TrashView />)
    expect(screen.getByText('Trash is empty.')).toBeTruthy()
  })
})

describe('TrashView Delete forever', () => {
  it('shows the 30-day note', () => {
    render(<TrashView />)
    expect(screen.getByText('Items in Trash are deleted forever after 30 days.')).toBeTruthy()
  })

  it('asks first, cancel does nothing, confirm deletes that item only', async () => {
    render(<TrashView />)
    const sec = screen.getByRole('region', { name: 'Habits, goals, quotes and templates' })
    const row = within(sec).getByText('Gone habit').closest('li')!
    await userEvent.click(within(row).getByRole('button', { name: 'Delete forever' }))
    expect(within(row).getByText('Delete forever? This cannot be undone.')).toBeTruthy()
    await userEvent.click(within(row).getByRole('button', { name: 'Cancel' }))
    expect(deleteForever).not.toHaveBeenCalled()
    await userEvent.click(within(row).getByRole('button', { name: 'Delete forever' }))
    await userEvent.click(within(row).getByRole('button', { name: 'Delete' }))
    expect(deleteForever).toHaveBeenCalledTimes(1)
    expect(deleteForever).toHaveBeenCalledWith(expect.anything(), 'habits', 'h1')
  })

  it('covers notes and tasks', async () => {
    usePagesStore.setState({ uid: 'u1', loaded: true, pages: [{ id: 'p1', title: 'Old note', content: '', parentId: null, order: 1, deletedAt: d, updatedAt: d }] as never })
    useTasksStore.setState({ uid: 'u1', loaded: true, tasks: [{ id: 'k1', title: 'Old task', deletedAt: d }] as never })
    render(<TrashView />)
    for (const [name, kind, id] of [['Old note', 'pages', 'p1'], ['Old task', 'tasks', 'k1']]) {
      const row = screen.getByText(name).closest('li')!
      await userEvent.click(within(row).getByRole('button', { name: 'Delete forever' }))
      await userEvent.click(within(row).getByRole('button', { name: 'Delete' }))
      expect(deleteForever).toHaveBeenCalledWith(expect.anything(), kind, id)
    }
  })

  const habitRow = () => within(screen.getByRole('region', { name: 'Habits, goals, quotes and templates' })).getByText('Gone habit').closest('li')!

  it('offline: says so instead of asking, and deletes nothing', async () => {
    vi.mocked(isOnline).mockReturnValueOnce(false)
    render(<TrashView />)
    const row = within(habitRow())
    await userEvent.click(row.getByRole('button', { name: 'Delete forever' }))
    expect(row.getByText('Connect to the internet to delete forever.')).toBeTruthy()
    expect(row.queryByText('Delete forever? This cannot be undone.')).toBeNull()
    expect(row.queryByRole('button', { name: 'Delete' })).toBeNull()
    expect(deleteForever).not.toHaveBeenCalled()
  })

  it('a failed delete shows an error next to the item and keeps the row', async () => {
    vi.mocked(deleteForever).mockRejectedValueOnce(new Error('denied'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<TrashView />)
    const row = within(habitRow())
    await userEvent.click(row.getByRole('button', { name: 'Delete forever' }))
    await userEvent.click(row.getByRole('button', { name: 'Delete' }))
    expect(await row.findByText('Could not delete. Try again.')).toBeTruthy()
    expect(row.getByRole('button', { name: 'Restore' })).toBeTruthy()
    expect(row.getByRole('button', { name: 'Delete forever' })).toBeTruthy()
  })
})

describe('events in Trash', () => {
  afterEach(() => useEventsStore.setState({ events: [] }))
  it('a deleted series is one row with its changed days; what Undo trashed is not listed', async () => {
    useEventsStore.setState({ uid: 'u1', events: [
      calEvent({ id: 's', title: 'Class', rrule: 'FREQ=DAILY', deletedAt: d }),
      calEvent({ id: 's_2026-12-17', title: 'Exam', seriesId: 's', seriesDay: '2026-12-17', deletedAt: d }),
      calEvent({ id: 'u', title: 'Undone', deletedAt: d, undoTrashed: true }),
      calEvent({ id: 'l', title: 'Live' }),
    ] })
    render(<TrashView />)
    const rows = within(screen.getByRole('region', { name: 'Events' })).getAllByRole('listitem')
    expect(rows).toHaveLength(1)
    await userEvent.click(within(rows[0]).getByRole('button', { name: 'Restore' }))
    expect(vi.mocked(restoreEvents).mock.lastCall![1]).toEqual(['s', 's_2026-12-17'])
  })
})

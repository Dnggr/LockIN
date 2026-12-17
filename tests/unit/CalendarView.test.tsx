import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import type { DragEndEvent } from '@dnd-kit/core'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({
  syncTracker: { run: vi.fn(), notifyPending: vi.fn() },
  isOnline: () => true,
}))
vi.mock('../../src/tasks/tasksRepo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/tasks/tasksRepo')>()),
  updateTask: vi.fn(),
}))

// jsdom has no layout, so collisions never resolve: capture the context props and drive onDragEnd directly.
const dnd = vi.hoisted(() => ({ props: null as null | { sensors: { sensor: { name: string }; options: unknown }[]; onDragEnd: (e: DragEndEvent) => void } }))
vi.mock('@dnd-kit/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@dnd-kit/core')>()
  return {
    ...actual,
    DndContext: (props: NonNullable<typeof dnd.props> & { children: React.ReactNode }) => {
      dnd.props = props
      return <actual.DndContext {...(props as object)} />
    },
  }
})

import { updateTask } from '../../src/tasks/tasksRepo'
import { useToastStore } from '../../src/ui/toast'
import { useTasksStore } from '../../src/tasks/tasksStore'
import { usePrefsStore } from '../../src/settings/prefsStore'
import { CalendarView } from '../../src/calendar/CalendarView'
import { todayStr } from '../../src/tasks/dates'
import type { Task } from '../../src/tasks/taskModel'

// 2026-12-16 is a Wednesday.
const TODAY = '2026-12-16'
const task = (id: string, patch: Partial<Task> = {}): Task => ({
  id, title: id, notes: '', priority: 0, deadline: null, targetDate: null, estimateMin: 25, limitMin: 19,
  actualMin: null, status: 'open', reminderAt: null, repeat: 'none', pageId: null, seriesId: null,
  completedAt: null, updatedAt: 0, syncedAt: null, deletedAt: null, ...patch,
})

function Where() {
  const l = useLocation()
  return <div data-testid="where">{l.pathname + l.search}</div>
}

function renderCal(path = '/calendar', tasks: Task[] = []) {
  act(() => useTasksStore.setState({ tasks }))
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/calendar" element={<CalendarView />} />
        <Route path="*" element={<div>elsewhere</div>} />
      </Routes>
      <Where />
    </MemoryRouter>,
  )
}
const cell = (day: string) => document.querySelector<HTMLElement>(`[data-day="${day}"]`)!
const dropOn = (id: string, day: string) =>
  act(() => dnd.props!.onDragEnd({ active: { id }, over: { id: day } } as unknown as DragEndEvent))

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 16, 12) })
  useTasksStore.setState({ uid: 'u1', loaded: true, serverSynced: true, tasks: [] })
  usePrefsStore.setState({ uid: 'u1', prefs: { parkinsonPct: 75, weekStart: 1, waterGoal: 8, journalTemplate: 'blank' } })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('CalendarView', () => {
  it('month view is a 6x7 grid starting Monday, today highlighted, outside days dimmed', () => {
    renderCal()
    expect(document.querySelectorAll('[data-day]')).toHaveLength(42)
    expect(document.querySelector('[data-day]')).toHaveAttribute('data-day', '2026-11-30')
    expect(within(cell(TODAY)).getByText('16')).toHaveAttribute('aria-current', 'date')
    expect(cell('2026-11-30')).toHaveClass('opacity-50')
    expect(cell('2026-12-01')).not.toHaveClass('opacity-50')
  })

  it('weekStart 0 starts the month grid and the week on Sunday', () => {
    usePrefsStore.setState({ prefs: { parkinsonPct: 75, weekStart: 0, waterGoal: 8, journalTemplate: 'blank' } })
    renderCal('/calendar?view=week&d=2026-12-16')
    const days = [...document.querySelectorAll('[data-day]')].map((e) => e.getAttribute('data-day'))
    expect(days).toEqual(['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19'])
  })

  it('week view shows 7 days starting Monday by default', () => {
    renderCal('/calendar?view=week&d=2026-12-16')
    const days = [...document.querySelectorAll('[data-day]')].map((e) => e.getAttribute('data-day'))
    expect(days).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'])
  })

  it('shows a task on its target day and a deadline marker on the deadline day', () => {
    renderCal('/calendar', [task('Report', { targetDate: '2026-12-17', deadline: '2026-12-22' })])
    expect(within(cell('2026-12-17')).getByRole('button', { name: 'Report' })).toBeInTheDocument()
    expect(within(cell('2026-12-17')).queryByText(/deadline/)).toBeNull()
    expect(within(cell('2026-12-22')).getByText(/⚑ deadline/)).toBeInTheDocument()
    expect(within(cell('2026-12-22')).queryByRole('button', { name: 'Report' })).toBeNull()
  })

  it('no marker when the target equals the deadline or there is no target; trashed tasks are hidden; done is struck through', () => {
    renderCal('/calendar', [
      task('Same', { targetDate: '2026-12-17', deadline: '2026-12-17' }),
      task('Dl', { deadline: '2026-12-18' }),
      task('Gone', { deadline: '2026-12-18', deletedAt: 5 }),
      task('Fin', { deadline: '2026-12-19', status: 'done' }),
    ])
    expect(screen.queryByText(/⚑ deadline/)).toBeNull()
    expect(within(cell('2026-12-18')).getByRole('button', { name: 'Dl' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Gone' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Fin' })).toHaveClass('line-through')
  })

  it('orders a day by time and shows the time on chips that have one (Q-5)', () => {
    const at = (h: number, m = 0) => new Date(2026, 11, 17, h, m).getTime()
    renderCal('/calendar', [
      task('Call mom', { deadline: '2026-12-17', reminderAt: at(15) }),
      task('Morning run', { deadline: '2026-12-17', reminderAt: at(6) }),
      task('Plain', { deadline: '2026-12-17', priority: 3 }),
    ])
    const chips = within(cell('2026-12-17')).getAllByRole('button').filter((b) => b.textContent !== '+')
    expect(chips.map((c) => c.textContent)).toEqual(['6:00 AMMorning run', '3:00 PMCall mom', 'Plain'])
  })

  it('a chip shows no time when its reminder is on another day (Q-5)', () => {
    renderCal('/calendar', [task('Eve', { deadline: '2026-12-17', reminderAt: new Date(2026, 11, 16, 18).getTime() })])
    expect(within(cell('2026-12-17')).getByRole('button', { name: 'Eve' })).toBeInTheDocument()
  })

  it('a drop that would leave the reminder in the past clears it and says so', () => {
    const past = new Date(2026, 11, 20, 9).getTime()
    renderCal('/calendar', [task('Bank', { deadline: '2026-12-20', reminderAt: past })])
    dropOn('Bank', '2026-12-16')
    expect(updateTask).toHaveBeenCalledWith(expect.anything(), 'Bank', { deadline: '2026-12-16', reminderAt: null })
    expect(useToastStore.getState().message).toBe('Reminder cleared: it would be in the past.')
  })

  it('a drop moves the reminder with the day (Q-4)', () => {
    const at = (d: number) => new Date(2026, 11, d, 14).getTime()
    renderCal('/calendar', [task('Bank', { deadline: '2026-12-17', reminderAt: at(17) })])
    dropOn('Bank', '2026-12-22')
    expect(updateTask).toHaveBeenCalledWith(expect.anything(), 'Bank', { deadline: '2026-12-22', reminderAt: at(22) })
  })

  it('shows 3 chips then "+N more", which opens the week of that day', async () => {
    vi.useRealTimers()
    renderCal('/calendar', ['a', 'b', 'c', 'd', 'e'].map((id) => task(id, { deadline: '2026-12-17' })))
    expect(within(cell('2026-12-17')).getAllByRole('button').filter((b) => b.textContent !== '+2 more')).toHaveLength(3)
    await userEvent.click(within(cell('2026-12-17')).getByRole('button', { name: '+2 more' }))
    expect(screen.getByTestId('where')).toHaveTextContent('view=week&d=2026-12-17')
    expect(within(cell('2026-12-17')).getAllByRole('button')).toHaveLength(5)
  })

  it('previous, next and Today move by month or week and live in the URL', async () => {
    vi.useRealTimers()
    renderCal('/calendar?view=month&d=2026-12-16')
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }))
    expect(screen.getByTestId('where')).toHaveTextContent('view=month&d=2027-01-16')
    await userEvent.click(screen.getByRole('button', { name: 'Week' }))
    await userEvent.click(screen.getByRole('button', { name: 'Previous week' }))
    expect(screen.getByTestId('where')).toHaveTextContent('view=week&d=2027-01-09')
    await userEvent.click(screen.getByRole('button', { name: 'Today' }))
    expect(screen.getByTestId('where')).toHaveTextContent(`view=week&d=${todayStr()}`)
  })

  it('a bad d falls back to today', () => {
    renderCal('/calendar?d=2026-02-31')
    expect(within(cell(TODAY)).getByText('16')).toHaveAttribute('aria-current', 'date')
  })

  it('"+" opens a new-task draft with that deadline; a chip opens the task', async () => {
    vi.useRealTimers()
    renderCal('/calendar', [task('Report', { deadline: '2026-12-17' })])
    const plus = within(cell('2026-12-18')).getByRole('link', { name: 'Add task on 2026-12-18' })
    expect(plus).toHaveClass('dark:text-neutral-400', 'dark:hover:text-neutral-200')
    await userEvent.click(plus)
    expect(screen.getByTestId('where')).toHaveTextContent('/tasks/new?deadline=2026-12-18')
    cleanup()
    renderCal('/calendar', [task('Report', { deadline: '2026-12-17' })])
    await userEvent.click(screen.getByRole('button', { name: 'Report' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/tasks/Report')
  })

  it('uses mouse (5 px) and touch (250 ms) sensors so taps still open the chip', () => {
    renderCal()
    const byName = Object.fromEntries(dnd.props!.sensors.map((s) => [s.sensor.name, s.options]))
    expect(byName.MouseSensor).toEqual({ activationConstraint: { distance: 5 } })
    expect(byName.TouchSensor).toEqual({ activationConstraint: { delay: 250, tolerance: 5 } })
  })

  it('dropping on another day writes one updateTask (target moves)', () => {
    renderCal('/calendar', [task('Report', { targetDate: '2026-12-17', deadline: '2026-12-22' })])
    dropOn('Report', '2026-12-18')
    expect(updateTask).toHaveBeenCalledTimes(1)
    expect(vi.mocked(updateTask).mock.calls[0].slice(1)).toEqual(['Report', { targetDate: '2026-12-18' }])
  })

  it('dropping past the deadline moves both; dropping on the same day or outside does nothing', () => {
    renderCal('/calendar', [task('Report', { targetDate: '2026-12-17', deadline: '2026-12-22' })])
    dropOn('Report', '2026-12-17')
    act(() => dnd.props!.onDragEnd({ active: { id: 'Report' }, over: null } as unknown as DragEndEvent))
    expect(updateTask).not.toHaveBeenCalled()
    dropOn('Report', '2026-12-25')
    expect(vi.mocked(updateTask).mock.calls[0][2]).toEqual({ targetDate: '2026-12-25', deadline: '2026-12-25' })
  })

  it('a deadline-only task moves its deadline', () => {
    renderCal('/calendar', [task('Report', { deadline: '2026-12-17' })])
    dropOn('Report', '2026-12-19')
    expect(vi.mocked(updateTask).mock.calls[0][2]).toEqual({ deadline: '2026-12-19' })
  })
})

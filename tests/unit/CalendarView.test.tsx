import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({ syncTracker: { run: vi.fn(), notifyPending: vi.fn() }, isOnline: () => true }))
vi.mock('../../src/tasks/tasksRepo', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../src/tasks/tasksRepo')>()), updateTask: vi.fn() }))
let nextId = 0
vi.mock('../../src/calendar/eventsRepo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/calendar/eventsRepo')>()),
  writeEvents: vi.fn(), saveCalendar: vi.fn(), newEventId: () => `new${++nextId}`, newCalendarId: () => 'newcal',
}))

import { mergeCalendars } from '../../src/calendar/calendars'
import { CalendarView } from '../../src/calendar/CalendarView'
import type { CalEvent } from '../../src/calendar/eventModel'
import { saveCalendar, writeEvents } from '../../src/calendar/eventsRepo'
import { useEventsStore } from '../../src/calendar/eventsStore'
import { usePrefsStore } from '../../src/settings/prefsStore'
import { todayStr } from '../../src/tasks/dates'
import type { Task } from '../../src/tasks/taskModel'
import { updateTask } from '../../src/tasks/tasksRepo'
import { useTasksStore } from '../../src/tasks/tasksStore'
import { useToastStore } from '../../src/ui/toast'
import { calEvent } from './calEvent'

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
function renderCal(path = '/calendar', { tasks = [], events = [] }: { tasks?: Task[]; events?: CalEvent[] } = {}) {
  act(() => { useTasksStore.setState({ tasks }); useEventsStore.setState({ events }) })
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
const month = () => screen.getByRole('group', { name: 'Month' })
const cell = (day: string) => document.querySelector<HTMLElement>(`[data-drop="month"][data-day="${day}"]`)!
const hours = (day: string) => screen.getByTestId(`hours-${day}`)
const days = () => [...document.querySelectorAll('[data-drop="time"]')].map((e) => e.getAttribute('data-day'))
const written = () => vi.mocked(writeEvents).mock.calls.at(-1)![1]
const undo = () => act(() => useToastStore.getState().action!.run())

/** jsdom has no layout: the element under the pointer is the one named here, its top at 0. */
const over = (el: HTMLElement | null) => { document.elementFromPoint = () => el }
const pointer = (type: string, el: Element | Window, y: number, x = 0) =>
  fireEvent(el, Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1 }), { isPrimary: true, pointerType: 'mouse' }))
function drag(from: Element, fromZone: HTMLElement, fromY: number, toZone: HTMLElement, toY: number) {
  over(fromZone)
  pointer('pointerdown', from, fromY)
  over(toZone)
  pointer('pointermove', window, toY + 20)
  pointer('pointermove', window, toY)
  pointer('pointerup', window, toY)
  // As a browser does. The app takes this one for the end of the drag.
  fireEvent.click(document.body)
}
const y = (hour: number) => hour * 48

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  nextId = 0
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 16, 12) })
  useTasksStore.setState({ uid: 'u1', loaded: true, serverSynced: true, tasks: [] })
  useEventsStore.setState({ uid: 'u1', loaded: true, serverSynced: true, events: [], calendars: mergeCalendars([]) })
  usePrefsStore.setState({ uid: 'u1', prefs: { parkinsonPct: 75, weekStart: 1, waterGoal: 8, journalTemplate: 'blank' } })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('month', () => {
  it('is a 6x7 grid starting Monday, today marked', () => {
    renderCal()
    expect(document.querySelectorAll('[data-drop="month"]')).toHaveLength(42)
    expect(document.querySelector('[data-drop="month"]')).toHaveAttribute('data-day', '2026-11-30')
    expect(within(cell(TODAY)).getByRole('button', { name: 'Wednesday, December 16' })).toHaveAttribute('aria-current', 'date')
  })
  it('shows events, tasks on their target day and deadlines on theirs; not what is trashed', () => {
    renderCal('/calendar', {
      events: [calEvent({ date: '2026-12-17' }), calEvent({ id: 'x', title: 'Gone', deletedAt: 1 })],
      tasks: [task('Report', { targetDate: '2026-12-17', deadline: '2026-12-22' }), task('Fin', { deadline: '2026-12-19', status: 'done' }), task('Trash', { deadline: '2026-12-19', deletedAt: 5 })],
    })
    expect(within(cell('2026-12-17')).getByRole('button', { name: 'Class, 9:00 AM to 10:00 AM' })).toBeInTheDocument()
    expect(within(cell('2026-12-17')).getByRole('button', { name: 'Report' })).toBeInTheDocument()
    expect(within(cell('2026-12-22')).getByRole('button', { name: 'Deadline: Report' })).toBeInTheDocument()
    expect(within(cell('2026-12-19')).getByRole('button', { name: 'Fin' })).toHaveClass('line-through')
    expect(within(month()).queryByRole('button', { name: /Gone|Trash/ })).toBeNull()
  })
  it('an event over several days is one thing for the keyboard', () => {
    renderCal('/calendar', { events: [calEvent({ title: 'Trip', time: null, days: 3 })] })
    expect(within(month()).getAllByRole('button', { name: 'Trip' })).toHaveLength(1)
    expect(cell('2026-12-18').querySelector('[aria-label="Trip"]')).toHaveAttribute('tabindex', '-1')
  })
  it('shows 3, then "+2 more", which opens the day', async () => {
    vi.useRealTimers()
    renderCal('/calendar?d=2026-12-17', { tasks: ['a', 'b', 'c', 'd', 'e'].map((id) => task(id, { deadline: '2026-12-17' })) })
    await userEvent.click(within(cell('2026-12-17')).getByRole('button', { name: '+2 more' }))
    expect(screen.getByTestId('where')).toHaveTextContent('view=day')
    expect(screen.getByTestId('where')).toHaveTextContent('d=2026-12-17')
    expect(days()).toEqual(['2026-12-17'])
  })
})

describe('week and day', () => {
  it('starts on the day set in Settings', () => {
    renderCal('/calendar?view=week&d=2026-12-16')
    expect(days()).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'])
    act(() => usePrefsStore.setState({ prefs: { parkinsonPct: 75, weekStart: 0, waterGoal: 8, journalTemplate: 'blank' } }))
    expect(days()[0]).toBe('2026-12-13')
  })
  it('puts timed things on the hours, the rest above, and a line at the time now', () => {
    renderCal('/calendar?view=week&d=2026-12-16', { events: [calEvent(), calEvent({ id: 'h', title: 'Holiday', time: null })], tasks: [task('Plain', { targetDate: TODAY }), task('Planned', { targetDate: TODAY, startTime: '10:00' })] })
    const block = within(hours(TODAY)).getByRole('button', { name: /^Class/ })
    expect(block).toHaveStyle({ top: '432px', height: '47px' })
    expect(within(hours(TODAY)).getByRole('button', { name: /^Planned/ })).toBeInTheDocument()
    expect(within(hours(TODAY)).queryByRole('button', { name: /Holiday|Plain/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Holiday' })).toBeInTheDocument()
    expect(within(hours(TODAY)).getByTestId('now')).toHaveStyle({ top: '576px' })
    expect(screen.getAllByTestId('now')).toHaveLength(1)
  })
  it('steps by the view, and a bad day falls back to today', async () => {
    vi.useRealTimers()
    renderCal('/calendar?view=month&d=2026-12-16')
    const where = () => screen.getByTestId('where').textContent
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }))
    expect(where()).toContain('d=2027-01-16')
    await userEvent.click(screen.getByRole('button', { name: 'Week' }))
    await userEvent.click(screen.getByRole('button', { name: 'Previous week' }))
    expect(where()).toContain('d=2027-01-09')
    await userEvent.click(screen.getByRole('button', { name: 'Day' }))
    await userEvent.click(screen.getByRole('button', { name: 'Next day' }))
    expect(where()).toContain('d=2027-01-10')
    await userEvent.click(screen.getByRole('button', { name: 'Today' }))
    expect(where()).toContain(`d=${todayStr()}`)
    cleanup()
    renderCal('/calendar?view=day&d=2026-02-31')
    expect(days()).toEqual([todayStr()])
  })
})

it('agenda lists only days that have something, a long event on each of its days', () => {
  renderCal('/calendar?view=agenda&d=2026-12-16', { events: [calEvent({ title: 'Trip', time: null, days: 2 }), calEvent({ id: 'b', title: 'Exam', date: '2026-12-20', place: 'Room 204' })] })
  const list = screen.getByRole('group', { name: 'Agenda' })
  expect(within(list).getAllByRole('region').map((r) => r.getAttribute('aria-label'))).toEqual(['Wednesday, December 16', 'Thursday, December 17', 'Sunday, December 20'])
  expect(within(list).getByText('9:00 AM to 10:00 AM')).toBeInTheDocument()
  expect(within(list).getByText(', Room 204')).toBeInTheDocument()
})

describe('making and changing events', () => {
  it('quick add writes the event; Undo trashes it without a trace in Trash', () => {
    renderCal()
    fireEvent.change(screen.getByLabelText('Quick add an event'), { target: { value: 'Lunch with Ana friday 12-1pm' } })
    expect(screen.getByText(/Fri, Dec 18, 12:00 PM to 1:00 PM/)).toBeInTheDocument()
    fireEvent.submit(screen.getByLabelText('Quick add an event').closest('form')!)
    expect(written()).toMatchObject([{ id: 'new1', set: { title: 'Lunch with Ana', date: '2026-12-18', time: '12:00', minutes: 60, calendarId: 'personal', reminders: [30], deletedAt: null } }])
    undo()
    expect(written()).toMatchObject([{ id: 'new1', set: { undoTrashed: true } }])
  })
  it('quick add without a day opens the form with the title', () => {
    renderCal()
    fireEvent.change(screen.getByLabelText('Quick add an event'), { target: { value: 'Buy milk' } })
    fireEvent.submit(screen.getByLabelText('Quick add an event').closest('form')!)
    expect(writeEvents).not.toHaveBeenCalled()
    expect(within(screen.getByRole('dialog', { name: 'New event' })).getByLabelText('Event title')).toHaveValue('Buy milk')
  })
  it('a click on an hour offers one hour there; the form saves it', () => {
    renderCal('/calendar?view=week&d=2026-12-16')
    over(hours('2026-12-17'))
    fireEvent.click(hours('2026-12-17'), { clientY: y(14.6) })
    const form = within(screen.getByRole('dialog', { name: 'New event' }))
    expect(form.getByLabelText('Start time')).toHaveValue('14:30')
    fireEvent.change(form.getByLabelText('Event title'), { target: { value: 'Dentist' } })
    fireEvent.change(form.getByLabelText('End time'), { target: { value: '16:00' } })
    fireEvent.click(form.getByRole('button', { name: 'Save' }))
    expect(written()).toMatchObject([{ set: { title: 'Dentist', date: '2026-12-17', time: '14:30', minutes: 90 } }])
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('a new "every Friday" set up on a Wednesday starts on Friday', () => {
    renderCal()
    over(cell(TODAY))
    fireEvent.click(cell(TODAY))
    const form = within(screen.getByRole('dialog', { name: 'New event' }))
    fireEvent.change(form.getByLabelText('Repeat'), { target: { value: 'custom' } })
    fireEvent.click(form.getByRole('button', { name: 'Fri' }))
    fireEvent.click(form.getByRole('button', { name: 'Wed' }))
    fireEvent.click(form.getByRole('button', { name: 'Save' }))
    expect(written()).toMatchObject([{ set: { date: '2026-12-18', time: null, days: 1, rrule: 'FREQ=WEEKLY;BYDAY=FR' } }])
  })
  it('an end before the start means past midnight', () => {
    renderCal('/calendar', { events: [calEvent({ time: '22:00' })] })
    fireEvent.click(within(cell(TODAY)).getByRole('button', { name: /^Class/ }))
    const form = within(screen.getByRole('dialog', { name: 'Edit event' }))
    fireEvent.change(form.getByLabelText('End time'), { target: { value: '01:00' } })
    fireEvent.click(form.getByRole('button', { name: 'Save' }))
    expect(written()).toEqual([{ id: 'e1', set: { minutes: 180 } }])
  })
  it('typing 11 as the end, digit by digit, is 11 the same day', () => {
    renderCal('/calendar', { events: [calEvent()] })
    fireEvent.click(within(cell(TODAY)).getByRole('button', { name: /^Class/ }))
    const end = screen.getByLabelText('End time')
    for (const value of ['01:00', '09:00', '11:00']) fireEvent.change(end, { target: { value } })
    expect(screen.getByLabelText('End date')).toHaveValue(TODAY)
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2026-12-17' } })
    fireEvent.change(end, { target: { value: '12:00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(written()).toEqual([{ id: 'e1', set: { minutes: 1440 + 180 } }])
  })
  it('a repeat that would end before its first chosen weekday happens once, and does not vanish', () => {
    renderCal()
    over(cell(TODAY))
    fireEvent.click(cell(TODAY))
    fireEvent.change(screen.getByLabelText('Repeat'), { target: { value: 'custom' } })
    fireEvent.change(screen.getByLabelText('Ends'), { target: { value: 'on' } })
    fireEvent.click(screen.getByRole('button', { name: 'Fri' }))
    fireEvent.click(screen.getByRole('button', { name: 'Wed' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(written()).toMatchObject([{ set: { date: '2026-12-18', rrule: 'FREQ=WEEKLY;BYDAY=FR;UNTIL=20261218' } }])
  })
  it('a start moved past "Ends on" is not saved: the field says so', () => {
    renderCal()
    over(cell(TODAY))
    fireEvent.click(cell(TODAY))
    fireEvent.change(screen.getByLabelText('Repeat'), { target: { value: 'custom' } })
    fireEvent.change(screen.getByLabelText('Ends'), { target: { value: 'on' } })
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2027-02-05' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(writeEvents).not.toHaveBeenCalled()
    expect(document.querySelectorAll('input:invalid')).toHaveLength(1)
  })
  it('a half-typed year is not taken', () => {
    renderCal('/calendar', { events: [calEvent()] })
    fireEvent.click(within(cell(TODAY)).getByRole('button', { name: /^Class/ }))
    const start = within(screen.getByRole('dialog')).getByLabelText('Start date')
    fireEvent.change(start, { target: { value: '0002-12-16' } })
    fireEvent.blur(start)
    expect(start).toHaveValue('2026-12-16')
  })
  it('leaving with changes asks; without changes it closes', () => {
    renderCal('/calendar', { events: [calEvent()] })
    const open = () => fireEvent.click(within(cell(TODAY)).getByRole('button', { name: /^Class/ }))
    open()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    open()
    fireEvent.change(screen.getByLabelText('Event title'), { target: { value: 'New' } })
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: 'Leave' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(writeEvents).not.toHaveBeenCalled()
  })
  it('a repeating event asks which ones, for a change and for a delete', () => {
    renderCal('/calendar', { events: [calEvent({ date: '2026-12-14', rrule: 'FREQ=DAILY' })] })
    const open = () => fireEvent.click(within(cell('2026-12-18')).getByRole('button', { name: /^Class/ }))
    open()
    fireEvent.change(screen.getByLabelText('Event title'), { target: { value: 'Exam' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Change repeating event' })).getByRole('button', { name: 'Change' }))
    expect(written()).toMatchObject([{ id: 'e1_2026-12-18', set: { title: 'Exam', date: '2026-12-18', seriesId: 'e1' } }, { id: 'e1', skip: { '2026-12-18': true } }])
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    fireEvent.click(screen.getByLabelText('This and later events'))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete repeating event' })).getByRole('button', { name: 'Delete' }))
    expect(written()).toEqual([{ id: 'e1', set: { rrule: 'FREQ=DAILY;UNTIL=20261217' } }])
    undo()
    expect(written()).toEqual([{ id: 'e1', set: { rrule: 'FREQ=DAILY' } }])
  })
  it('a changed repeat cannot be for one day only', () => {
    renderCal('/calendar', { events: [calEvent({ date: '2026-12-14', rrule: 'FREQ=DAILY' })] })
    fireEvent.click(within(cell('2026-12-18')).getByRole('button', { name: /^Class/ }))
    fireEvent.change(screen.getByLabelText('Repeat'), { target: { value: 'week' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.queryByLabelText('This event')).toBeNull()
    expect(screen.getByLabelText('All events')).toBeInTheDocument()
  })
  it('a reminder opens its event on that day and leaves the address clean', async () => {
    vi.useRealTimers()
    renderCal('/calendar?view=day&d=2026-12-18&event=e1', { events: [calEvent({ date: '2026-12-14', rrule: 'FREQ=DAILY' })] })
    await waitFor(() => expect(screen.getByLabelText('Start date')).toHaveValue('2026-12-18'))
    expect(screen.getByTestId('where')).not.toHaveTextContent('event=')
  })
  it('"Make it a task" takes the title and the day along', () => {
    renderCal()
    over(cell('2026-12-18'))
    fireEvent.click(cell('2026-12-18'))
    fireEvent.change(screen.getByLabelText('Event title'), { target: { value: 'Pay rent' } })
    fireEvent.click(screen.getByRole('button', { name: 'Make it a task' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/tasks/new?deadline=2026-12-18&title=Pay%20rent')
  })
})

describe('dragging', () => {
  it('moves an event on the hours, and Undo puts it back', () => {
    renderCal('/calendar?view=week&d=2026-12-16', { events: [calEvent()] })
    drag(screen.getByRole('button', { name: /^Class/ }), hours(TODAY), y(9.5), hours('2026-12-18'), y(11.5))
    expect(written()).toEqual([{ id: 'e1', set: { date: '2026-12-18', time: '11:00', minutes: 60, days: 1 } }])
    undo()
    expect(written()).toEqual([{ id: 'e1', set: { date: TODAY, time: '09:00', minutes: 60, days: 1 } }])
  })
  it('pulls the edge, and draws a new one on empty space', () => {
    renderCal('/calendar?view=week&d=2026-12-16', { events: [calEvent()] })
    drag(screen.getByRole('button', { name: /^Class/ }).querySelector('[data-resize]')!, hours(TODAY), y(10), hours(TODAY), y(11.25))
    expect(written()).toMatchObject([{ set: { time: '09:00', minutes: 135 } }])
    drag(hours('2026-12-17'), hours('2026-12-17'), y(13), hours('2026-12-17'), y(15))
    const form = within(screen.getByRole('dialog', { name: 'New event' }))
    expect(form.getByLabelText('Start time')).toHaveValue('13:00')
    expect(form.getByLabelText('End time')).toHaveValue('15:00')
  })
  it('onto the all-day row the reminder becomes one for a whole day', () => {
    renderCal('/calendar?view=week&d=2026-12-16', { events: [calEvent({ reminders: [30] })] })
    drag(screen.getByRole('button', { name: /^Class/ }), hours(TODAY), y(9.5), document.querySelector<HTMLElement>(`[data-drop="lane"][data-day="${TODAY}"]`)!, 0)
    expect(written()).toMatchObject([{ set: { time: null, reminders: [-540] } }])
  })
  it('a drag that ends where it began, or is given up with Escape, changes nothing', () => {
    renderCal('/calendar?view=week&d=2026-12-16', { events: [calEvent()] })
    const block = screen.getByRole('button', { name: /^Class/ })
    drag(block, hours(TODAY), y(9.5), hours(TODAY), y(9.5))
    over(hours(TODAY))
    pointer('pointerdown', block, y(9.5))
    pointer('pointermove', window, y(12))
    fireEvent.keyDown(window, { key: 'Escape' })
    pointer('pointerup', window, y(12))
    fireEvent.click(document.body)
    expect(writeEvents).not.toHaveBeenCalled()
  })
  it('a repeating one asks, and Cancel leaves it where it was', () => {
    renderCal('/calendar?view=week&d=2026-12-16', { events: [calEvent({ rrule: 'FREQ=WEEKLY' })] })
    drag(screen.getByRole('button', { name: /^Class/ }), hours(TODAY), y(9.5), hours('2026-12-17'), y(9.5))
    expect(screen.getByTestId('ghost')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(writeEvents).not.toHaveBeenCalled()
    expect(screen.queryByTestId('ghost')).toBeNull()
  })
  it('a task: onto an hour, to another day with its reminder, and one that is late from the list', () => {
    const at = (d: number) => new Date(2026, 11, d, 14).getTime()
    renderCal('/calendar?view=week&d=2026-12-16', { tasks: [task('Bank', { targetDate: '2026-12-17', reminderAt: at(17) }), task('Late', { deadline: '2026-12-10' }), task('Someday', { estimateMin: null, limitMin: null })] })
    const lane = (day: string) => document.querySelector<HTMLElement>(`[data-drop="lane"][data-day="${day}"]`)!
    drag(within(lane('2026-12-17')).getByRole('button', { name: /^Bank/ }), lane('2026-12-17'), 0, hours('2026-12-17'), y(10))
    expect(vi.mocked(updateTask).mock.lastCall!.slice(1)).toEqual(['Bank', { startTime: '10:00' }])
    drag(within(lane('2026-12-17')).getByRole('button', { name: /^Bank/ }), lane('2026-12-17'), 0, lane('2026-12-19'), 0)
    expect(vi.mocked(updateTask).mock.lastCall!.slice(1)).toEqual(['Bank', { targetDate: '2026-12-19', reminderAt: at(19) }])
    const plan = within(screen.getByRole('region', { name: 'Tasks to plan' }))
    drag(plan.getByRole('button', { name: 'Late' }), document.body, 0, hours(TODAY), y(16))
    expect(vi.mocked(updateTask).mock.lastCall!.slice(1)).toEqual(['Late', { deadline: TODAY, startTime: '16:00' }])
    drag(plan.getByRole('button', { name: 'Someday' }), document.body, 0, lane(TODAY), 0)
    expect(vi.mocked(updateTask).mock.lastCall!.slice(1)).toEqual(['Someday', { targetDate: TODAY, estimateMin: 30, limitMin: 23 }])
    undo()
    expect(vi.mocked(updateTask).mock.lastCall!.slice(1)).toEqual(['Someday', { targetDate: null, estimateMin: null, limitMin: null }])
  })
  it('a move that would leave the reminder in the past clears it and says so', () => {
    renderCal('/calendar', { tasks: [task('Bank', { deadline: '2026-12-20', reminderAt: new Date(2026, 11, 20, 9).getTime() })] })
    drag(within(cell('2026-12-20')).getByRole('button', { name: /^Bank/ }), cell('2026-12-20'), 0, cell(TODAY), 0)
    expect(vi.mocked(updateTask).mock.lastCall!.slice(1)).toEqual(['Bank', { deadline: TODAY, reminderAt: null }])
    expect(useToastStore.getState().message).toBe('Reminder cleared: it would be in the past.')
  })
})

describe('calendars', () => {
  const list = () => within(screen.getByRole('region', { name: 'Calendars' }))
  it('hides one, adds one, and refuses to be left with none', () => {
    renderCal('/calendar', { events: [calEvent()] })
    fireEvent.click(list().getByLabelText('School'))
    expect(vi.mocked(saveCalendar).mock.lastCall!.slice(1)).toEqual(['school', { hidden: true }])
    act(() => useEventsStore.setState({ calendars: mergeCalendars([{ id: 'school', hidden: true }]) }))
    expect(within(cell(TODAY)).queryByRole('button', { name: /^Class/ })).toBeNull()
    fireEvent.click(list().getByRole('button', { name: 'Add calendar' }))
    fireEvent.change(screen.getByLabelText('Calendar name'), { target: { value: 'Gym' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(vi.mocked(saveCalendar).mock.lastCall!.slice(1)).toMatchObject(['newcal', { name: 'Gym', order: 3 }])
    act(() => useEventsStore.setState({ calendars: mergeCalendars([{ id: 'school', removed: true }, { id: 'work', removed: true }]) }))
    fireEvent.click(list().getByRole('button', { name: 'Edit Personal' }))
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
  })
  it('deleting one sends its events to Trash, and Undo brings both back', () => {
    renderCal('/calendar', { events: [calEvent(), calEvent({ id: 'w', calendarId: 'work' })] })
    fireEvent.click(list().getByRole('button', { name: 'Edit School' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(screen.getByText(/1 event will go to Trash/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Delete calendar' }))
    expect(vi.mocked(saveCalendar).mock.lastCall!.slice(1)).toEqual(['school', { removed: true }])
    expect(written()).toMatchObject([{ id: 'e1', set: { deletedAt: expect.any(Number) } }])
    undo()
    expect(vi.mocked(saveCalendar).mock.lastCall!.slice(1)).toEqual(['school', { removed: false }])
    expect(written()).toEqual([{ id: 'e1', set: { deletedAt: null, undoTrashed: null } }])
  })
  it('imports a file into a calendar of its name, once', async () => {
    vi.useRealTimers()
    renderCal()
    const text = 'BEGIN:VCALENDAR\r\nX-WR-CALNAME:Semester\r\nBEGIN:VEVENT\r\nUID:q\r\nDTSTART:20261216T090000\r\nSUMMARY:Quiz\r\nEND:VEVENT\r\nEND:VCALENDAR'
    fireEvent.click(list().getByRole('button', { name: 'Import' }))
    fireEvent.change(screen.getByLabelText('Calendar file'), { target: { files: [new File([text], 'x.ics')] } })
    await screen.findByText(/1 event in Semester/)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Import' }))
    expect(vi.mocked(saveCalendar).mock.lastCall!.slice(1)).toMatchObject(['newcal', { name: 'Semester' }])
    expect(written()).toMatchObject([{ set: { title: 'Quiz', calendarId: 'newcal' } }])
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({
  syncTracker: { run: vi.fn(), notifyPending: vi.fn() },
  isOnline: () => true,
}))
vi.mock('../../src/tasks/tasksRepo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/tasks/tasksRepo')>()),
  createTask: vi.fn(() => 'new-task'),
  patchSubtask: vi.fn(),
  updateTask: vi.fn(),
  setTaskDone: vi.fn(),
  trashTask: vi.fn(),
  restoreTask: vi.fn(),
}))
vi.mock('../../src/focus/focusRepo', () => ({ recordSession: vi.fn() }))
vi.mock('../../src/notes/pagesRepo', () => ({
  listenLocalPages: vi.fn(),
  listenRemoteChanges: vi.fn(),
}))

import { createTask, patchSubtask, restoreTask, trashTask, updateTask } from '../../src/tasks/tasksRepo'
import { useTasksStore } from '../../src/tasks/tasksStore'
import { usePagesStore } from '../../src/notes/pagesStore'
import { usePrefsStore } from '../../src/settings/prefsStore'
import { TasksView } from '../../src/tasks/TasksView'
import { addDays, todayStr } from '../../src/tasks/dates'
import { dayOfWeek } from '../../src/tasks/repeat'
import { TITLE_MAX, type Task } from '../../src/tasks/taskModel'
import { flushAll } from '../../src/sync/flushRegistry'
import { TIMER_KEY, useTimerStore } from '../../src/focus/timerStore'
import { recordSession } from '../../src/focus/focusRepo'
import { dismissToast, useToastStore } from '../../src/ui/toast'

const today = todayStr()
const task = (patch: Partial<Task> = {}): Task => ({
  id: 't1', title: 'Write report', notes: '', priority: 0, deadline: null, targetDate: null, estimateMin: null,
  limitMin: null, actualMin: null, status: 'open', reminderAt: null, repeat: 'none', pageId: null, seriesId: null,
  completedAt: null, updatedAt: 0, syncedAt: null, deletedAt: null, ...patch,
})

function Where() {
  const l = useLocation()
  return <div data-testid="where">{l.pathname + l.search}</div>
}

function open(t: Task = task(), path = '/tasks/t1?tab=nodate') {
  act(() => useTasksStore.setState({ tasks: [t] }))
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/tasks/:id?" element={<TasksView />} />
      </Routes>
      <Where />
    </MemoryRouter>,
  )
  return within(screen.getByRole('complementary', { name: 'Task editor' }))
}

const setDate = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const chip = (name: string) => screen.getByRole('button', { name })
const lastPatch = () => vi.mocked(updateTask).mock.calls.at(-1)?.[2]

beforeEach(() => {
  vi.clearAllMocks()
  dismissToast()
  useTasksStore.setState({ uid: 'u1', loaded: true, serverSynced: true, tasks: [] })
  usePagesStore.setState({ uid: 'u1', loaded: true, serverSynced: true, pages: [] })
  usePrefsStore.setState({ uid: 'u1', prefs: { parkinsonPct: 75, weekStart: 1, waterGoal: 8, journalTemplate: 'blank' } })
})
afterEach(() => {
  cleanup()
  act(() => useTimerStore.setState({ timer: null }))
  localStorage.removeItem(TIMER_KEY)
  vi.useRealTimers()
})

describe('TaskEditor', () => {
  it('moving the target date moves the reminder by the same days, keeping the clock time (Q-4)', () => {
    open(task({ targetDate: '2030-01-10', reminderAt: new Date(2030, 0, 10, 14, 0).getTime(), estimateMin: 25, limitMin: 19 }))
    setDate('Target date', '2030-01-14')
    act(() => { flushAll() })
    expect(lastPatch()).toEqual({ targetDate: '2030-01-14', reminderAt: new Date(2030, 0, 14, 14, 0).getTime() })
  })

  it('an earlier day that would put the reminder in the past clears it with a toast', () => {
    const t = task({ targetDate: '2031-01-10', reminderAt: new Date(2031, 0, 10, 14, 0).getTime(), estimateMin: 25, limitMin: 19 })
    open(t)
    setDate('Target date', '2020-01-05')
    act(() => { flushAll() })
    expect(lastPatch()).toEqual({ targetDate: '2020-01-05', reminderAt: null })
    expect(useToastStore.getState().message).toBe('Reminder cleared: it would be in the past.')
  })

  it('a task with no date keeps its reminder when it gets one', () => {
    open(task({ reminderAt: new Date(2030, 0, 10, 14, 0).getTime(), estimateMin: 25, limitMin: 19 }))
    setDate('Target date', '2030-01-14')
    act(() => { flushAll() })
    expect(lastPatch()).not.toHaveProperty('reminderAt')
  })

  it('a reminder in the past is refused with a message and not saved (M25)', () => {
    open()
    const input = screen.getByLabelText('Remind me')
    fireEvent.change(input, { target: { value: '2020-12-01T09:00' } })
    fireEvent.blur(input)
    expect(screen.getByRole('alert')).toHaveTextContent('Pick a time in the future.')
    expect(updateTask).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { value: '2030-12-01T09:00' } })
    fireEvent.blur(input)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(updateTask).toHaveBeenCalledTimes(1)
  })

  it('the quick-add default estimate of 30 min is a chip, not Custom (M6)', () => {
    open(task({ deadline: addDays(today, 2), estimateMin: 30, limitMin: 23 }))
    expect(chip('30 min')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByLabelText('Custom minutes')).toBeNull()
  })

  it('opening a task writes nothing', () => {
    open(task({ deadline: addDays(today, 3), estimateMin: 60, limitMin: 45 }))
    expect(updateTask).not.toHaveBeenCalled()
  })

  it('Today, Tomorrow and Next Monday set the target in one tap', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    open(task({ estimateMin: 25, limitMin: 19 }))
    fireEvent.click(chip('Tomorrow'))
    act(() => vi.advanceTimersByTime(2000))
    expect(lastPatch()).toEqual({ targetDate: addDays(today, 1) })
    expect(chip('Tomorrow')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(chip('Next Monday'))
    const monday = (screen.getByLabelText('Target date') as HTMLInputElement).value
    expect(dayOfWeek(monday)).toBe(1)
    expect(monday > addDays(today, 1) && monday <= addDays(today, 8)).toBe(true)
  })

  it('a deadline 10 days out pre-fills the target to day 5, and "Clear target" clears it', async () => {
    open()
    setDate('Deadline', addDays(today, 10))
    expect(screen.getByLabelText('Target date')).toHaveValue(addDays(today, 5))
    expect(screen.getByText('Suggested: halfway to the deadline')).toBeInTheDocument()
    await userEvent.click(chip('Clear target'))
    expect(screen.getByLabelText('Target date')).toHaveValue('')
    expect(screen.queryByText('Suggested: halfway to the deadline')).toBeNull()
    // "Clear target" sticks: a later deadline change does not suggest again.
    setDate('Deadline', addDays(today, 20))
    expect(screen.getByLabelText('Target date')).toHaveValue('')
  })

  it('does not overwrite a target the task already had', () => {
    open(task({ deadline: addDays(today, 6), targetDate: addDays(today, 1), estimateMin: 25, limitMin: 19 }))
    setDate('Deadline', addDays(today, 10))
    expect(screen.getByLabelText('Target date')).toHaveValue(addDays(today, 1))
  })

  it('choosing 60 shows a limit of 45 at 75%', async () => {
    open()
    await userEvent.click(chip('60 min'))
    expect(screen.getByLabelText('Time limit (min)')).toHaveValue('45')
  })

  it('the limit follows the estimate with the current pct until the user edits it', async () => {
    usePrefsStore.setState({ prefs: { parkinsonPct: 50, weekStart: 1, waterGoal: 8, journalTemplate: 'blank' } })
    open()
    await userEvent.click(chip('60 min'))
    expect(screen.getByLabelText('Time limit (min)')).toHaveValue('30')
    await userEvent.click(chip('90 min'))
    expect(screen.getByLabelText('Time limit (min)')).toHaveValue('45')
    fireEvent.change(screen.getByLabelText('Time limit (min)'), { target: { value: '50' } })
    await userEvent.click(chip('25 min'))
    expect(screen.getByLabelText('Time limit (min)')).toHaveValue('50')
    // Only what the user changed (plus a limit that follows the estimate) is written.
    expect(lastPatch()).toEqual({ estimateMin: 25, limitMin: 50 })
  })

  it('a limit that is not a whole number of at least 1 shows a message and saves nothing', async () => {
    open(task({ estimateMin: 60, limitMin: 45 }))
    for (const v of ['0', '2.5', '', 'abc']) {
      fireEvent.change(screen.getByLabelText('Time limit (min)'), { target: { value: v } })
      expect(screen.getByText('Enter a whole number of minutes, 1 or more.')).toBeInTheDocument()
    }
    expect(updateTask).not.toHaveBeenCalled()
  })

  it('an estimate of 120 shows the split hint', async () => {
    open()
    await userEvent.click(chip('Custom'))
    await userEvent.type(screen.getByLabelText('Custom minutes'), '120')
    expect(screen.getByText('Over 90 minutes. Consider splitting it: add subtasks above.')).toBeInTheDocument()
  })

  it('typing a custom estimate "120" writes once, 2 s after typing stops, with the limit at 75%', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    open()
    fireEvent.click(chip('Custom'))
    for (const v of ['1', '12', '120']) fireEvent.change(screen.getByLabelText('Custom minutes'), { target: { value: v } })
    expect(screen.getByLabelText('Time limit (min)')).toHaveValue('90')
    act(() => vi.advanceTimersByTime(1999))
    expect(updateTask).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1))
    expect(updateTask).toHaveBeenCalledTimes(1)
    expect(lastPatch()).toEqual({ estimateMin: 120, limitMin: 90 })
  })

  it('typing a limit writes once after typing stops', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    open(task({ estimateMin: 60, limitMin: 45 }))
    for (const v of ['3', '30']) fireEvent.change(screen.getByLabelText('Time limit (min)'), { target: { value: v } })
    expect(updateTask).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(2000))
    expect(updateTask).toHaveBeenCalledTimes(1)
    expect(lastPatch()).toEqual({ limitMin: 30 })
  })

  it('typing a date year digit by digit writes nothing until the year is complete', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    open(task({ estimateMin: 25, limitMin: 19 }))
    const deadline = addDays(today, 10)
    const [y, rest] = [deadline.slice(0, 4), deadline.slice(4)]
    for (const year of [`000${y[0]}`, `00${y.slice(0, 2)}`, `0${y.slice(0, 3)}`]) {
      setDate('Deadline', year + rest)
      act(() => vi.advanceTimersByTime(2500))
      expect(updateTask).not.toHaveBeenCalled()
      expect(screen.queryByRole('alert')).toBeNull()
    }
    setDate('Deadline', deadline)
    act(() => vi.advanceTimersByTime(2000))
    expect(updateTask).toHaveBeenCalledTimes(1)
    expect(lastPatch()).toEqual({ deadline, targetDate: addDays(today, 5) })
  })

  it('a date that is still not a full date on blur says so, and is not saved', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    open(task({ estimateMin: 25, limitMin: 19 }))
    setDate('Deadline', '0020-12-20')
    expect(screen.queryByText('Enter a full date.')).toBeNull()
    fireEvent.blur(screen.getByLabelText('Deadline'))
    expect(screen.getByText('Enter a full date.')).toBeInTheDocument()
    expect(screen.getByLabelText('Deadline')).toHaveValue('0020-12-20')
    act(() => vi.advanceTimersByTime(5000))
    expect(updateTask).not.toHaveBeenCalled()
    setDate('Deadline', '2120-12-20')
    fireEvent.blur(screen.getByLabelText('Deadline'))
    expect(screen.getByText('Enter a full date.')).toBeInTheDocument()
  })

  it('Close writes a pending draft once', async () => {
    open(task({ estimateMin: 25, limitMin: 19 }))
    const deadline = addDays(today, 10)
    setDate('Deadline', deadline)
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'n' } })
    await userEvent.click(chip('Close'))
    cleanup()
    expect(updateTask).toHaveBeenCalledTimes(1)
    expect(lastPatch()).toEqual({ notes: 'n', deadline, targetDate: addDays(today, 5) })
  })

  it("another device's date change is shown while the field is untouched, and not reverted by an estimate change", async () => {
    const d1 = addDays(today, 3)
    const d2 = addDays(today, 8)
    const t = task({ deadline: d1, targetDate: d1, estimateMin: 25, limitMin: 19 })
    open(t)
    act(() => useTasksStore.setState({ tasks: [{ ...t, deadline: d2, targetDate: addDays(today, 4), updatedAt: 9 }] }))
    expect(screen.getByLabelText('Deadline')).toHaveValue(d2)
    expect(screen.getByLabelText('Target date')).toHaveValue(addDays(today, 4))
    expect(updateTask).not.toHaveBeenCalled()
    await userEvent.click(chip('60 min'))
    expect(updateTask).toHaveBeenCalledTimes(1)
    expect(lastPatch()).toEqual({ estimateMin: 60, limitMin: 45 })
    expect(screen.getByLabelText('Deadline')).toHaveValue(d2)
  })

  it('a field the user is editing keeps the local value when another device changes it', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const t = task({ deadline: addDays(today, 3), targetDate: addDays(today, 3), estimateMin: 25, limitMin: 19, title: 'Mine' })
    open(t)
    setDate('Deadline', addDays(today, 6))
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Mine 2' } })
    act(() => useTasksStore.setState({ tasks: [{ ...t, deadline: addDays(today, 9), title: 'Theirs', estimateMin: 45, limitMin: 34 }] }))
    expect(screen.getByLabelText('Deadline')).toHaveValue(addDays(today, 6))
    expect(screen.getByLabelText('Title')).toHaveValue('Mine 2')
    expect(screen.getByLabelText('Time limit (min)')).toHaveValue('34')
    act(() => vi.advanceTimersByTime(2000))
    expect(updateTask).toHaveBeenCalledTimes(1)
    expect(lastPatch()).toEqual({ title: 'Mine 2', deadline: addDays(today, 6) })
  })

  it('a custom estimate outside whole 1 to 1440 shows a message and saves nothing', async () => {
    open()
    await userEvent.click(chip('Custom'))
    for (const v of ['0', '1441', '2.5', '-3', 'x']) {
      fireEvent.change(screen.getByLabelText('Custom minutes'), { target: { value: v } })
      expect(screen.getByText('Enter 1 to 1440 minutes.')).toBeInTheDocument()
    }
    expect(updateTask).not.toHaveBeenCalled()
  })

  it('a deadline without an estimate is held as a draft; picking 45 saves dates, estimate and limit at once', async () => {
    open()
    const deadline = addDays(today, 10)
    setDate('Deadline', deadline)
    expect(screen.getByText('How long should this take? Dated tasks need an estimate.')).toBeInTheDocument()
    expect(updateTask).not.toHaveBeenCalled()
    await userEvent.click(chip('45 min'))
    expect(updateTask).toHaveBeenCalledTimes(1)
    expect(vi.mocked(updateTask).mock.calls[0][1]).toBe('t1')
    expect(lastPatch()).toEqual({ deadline, targetDate: addDays(today, 5), estimateMin: 45, limitMin: 34 })
    expect(screen.queryByText('How long should this take? Dated tasks need an estimate.')).toBeNull()
  })

  it('a target after the deadline shows a message and saves nothing', () => {
    open(task({ deadline: addDays(today, 3), estimateMin: 25, limitMin: 19 }))
    setDate('Target date', addDays(today, 5))
    expect(screen.getByText('Target date must be on or before the deadline.')).toBeInTheDocument()
    expect(updateTask).not.toHaveBeenCalled()
  })

  it('title and notes save once 2 s after typing stops; priority saves on change', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    open()
    const title = screen.getByLabelText('Title')
    expect(title).toHaveAttribute('maxLength', String(TITLE_MAX))
    fireEvent.change(title, { target: { value: 'Write the' } })
    fireEvent.change(title, { target: { value: 'Write the report' } })
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'two pages' } })
    act(() => vi.advanceTimersByTime(1999))
    expect(updateTask).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1))
    expect(updateTask).toHaveBeenCalledTimes(1)
    expect(lastPatch()).toEqual({ title: 'Write the report', notes: 'two pages' })
    fireEvent.change(screen.getByLabelText('Priority'), { target: { value: '3' } })
    expect(lastPatch()).toEqual({ priority: 3 })
  })

  it('Remind me saves once on blur, not while a time is being typed', () => {
    open()
    const input = screen.getByLabelText('Remind me')
    // Chromium reports each segment as it is typed: 09:00 → 01:00 → 11:45.
    fireEvent.change(input, { target: { value: '2030-12-17T01:00' } })
    fireEvent.change(input, { target: { value: '2030-12-17T11:45' } })
    expect(updateTask).not.toHaveBeenCalled()
    expect(input).toHaveValue('2030-12-17T11:45')
    fireEvent.blur(input)
    expect(updateTask).toHaveBeenCalledTimes(1)
    expect(lastPatch()).toEqual({ reminderAt: new Date(2030, 11, 17, 11, 45).getTime() })
  })

  it('Remind me saves on Enter, and the blur after it does not save again', () => {
    open()
    const input = screen.getByLabelText('Remind me')
    fireEvent.change(input, { target: { value: '2030-12-17T09:00' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(lastPatch()).toEqual({ reminderAt: new Date(2030, 11, 17, 9, 0).getTime() })
    fireEvent.blur(input)
    expect(updateTask).toHaveBeenCalledTimes(1)
  })

  it('an emptied, unchanged or partial reminder is no change; only Clear removes it', () => {
    const at = new Date(2026, 11, 17, 9, 30).getTime()
    open(task({ reminderAt: at }))
    const input = screen.getByLabelText('Remind me')
    fireEvent.blur(input)
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.blur(input)
    fireEvent.change(input, { target: { value: '0002-12-17T09:30' } })
    fireEvent.blur(input)
    expect(updateTask).not.toHaveBeenCalled()
    expect(input).toHaveValue('2026-12-17T09:30')
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(updateTask).toHaveBeenCalledTimes(1)
    expect(lastPatch()).toEqual({ reminderAt: null })
    expect(input).toHaveValue('')
  })

  it('clicking Clear while a time is being typed writes only null', async () => {
    open(task({ reminderAt: new Date(2026, 11, 17, 9, 0).getTime() }))
    const input = screen.getByLabelText('Remind me')
    input.focus()
    fireEvent.change(input, { target: { value: '2026-12-17T01:00' } })
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(updateTask).toHaveBeenCalledTimes(1)
    expect(lastPatch()).toEqual({ reminderAt: null })
  })

  it('Clear without a reminder writes nothing', () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(updateTask).not.toHaveBeenCalled()
  })

  it('a reminder changed on another device shows unless one is being typed', () => {
    open()
    const input = screen.getByLabelText('Remind me')
    act(() => useTasksStore.setState({ tasks: [task({ reminderAt: new Date(2026, 11, 18, 8, 0).getTime() })] }))
    expect(input).toHaveValue('2026-12-18T08:00')
    fireEvent.change(input, { target: { value: '2026-12-19T10:00' } })
    act(() => useTasksStore.setState({ tasks: [task({ reminderAt: new Date(2026, 11, 20, 8, 0).getTime() })] }))
    expect(input).toHaveValue('2026-12-19T10:00')
  })

  it('Delete while the task timer runs ends the timer as Stop does (F2b)', async () => {
    open()
    act(() => useTimerStore.getState().startTask(task()))
    await userEvent.click(chip('Delete'))
    expect(trashTask).toHaveBeenCalledTimes(1)
    expect(useTimerStore.getState().timer).toBeNull()
    expect(recordSession).toHaveBeenCalledTimes(1)
    expect(recordSession).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ taskId: 't1' }))
  })

  it('shows a stored reminder in local time', () => {
    open(task({ reminderAt: new Date(2026, 11, 17, 9, 30).getTime() }))
    expect(screen.getByLabelText('Remind me')).toHaveValue('2026-12-17T09:30')
  })

  it('an empty title is never saved', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    open()
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'New' } })
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: '  ' } })
    expect(screen.getByText('Title is required.')).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(5000))
    expect(updateTask).not.toHaveBeenCalled()
  })

  it('Close flushes pending text at once', async () => {
    open()
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'draft' } })
    await userEvent.click(chip('Close'))
    expect(updateTask).toHaveBeenCalledTimes(1)
    expect(lastPatch()).toEqual({ notes: 'draft' })
  })

  it('unmount flushes pending text', () => {
    open()
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Renamed' } })
    cleanup()
    expect(updateTask).toHaveBeenCalledTimes(1)
    expect(lastPatch()).toEqual({ title: 'Renamed' })
  })

  it('Delete flushes pending text before trashing', async () => {
    open()
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Renamed' } })
    await userEvent.click(chip('Delete'))
    expect(lastPatch()).toEqual({ title: 'Renamed' })
    expect(vi.mocked(updateTask).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(trashTask).mock.invocationCallOrder[0])
  })

  it('flushAll and the page being hidden flush pending text', () => {
    open()
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'a' } })
    flushAll()
    expect(lastPatch()).toEqual({ notes: 'a' })
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'ab' } })
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    expect(updateTask).toHaveBeenCalledTimes(2)
    expect(lastPatch()).toEqual({ notes: 'ab' })
  })

  it('a half-erased date (badInput) changes nothing and keeps repeat', () => {
    open(task({ deadline: addDays(today, 3), estimateMin: 25, limitMin: 19, repeat: 'weekly' }))
    const input = screen.getByLabelText('Deadline') as HTMLInputElement
    Object.defineProperty(input, 'validity', { configurable: true, value: { ...input.validity, badInput: true } })
    fireEvent.change(input, { target: { value: '' } })
    expect(updateTask).not.toHaveBeenCalled()
    expect(input).toHaveValue(addDays(today, 3))
    expect(screen.getByLabelText('Repeat')).toBeEnabled()
  })

  it('Start time: only with a date, written on leaving the field, and emptied again', () => {
    open()
    expect(screen.queryByLabelText('Start time')).toBeNull()
    cleanup()
    open(task({ deadline: today, estimateMin: 25 }))
    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '10:30' } })
    expect(updateTask).not.toHaveBeenCalled()
    fireEvent.blur(screen.getByLabelText('Start time'))
    expect(lastPatch()).toEqual({ startTime: '10:30' })
    cleanup()
    open(task({ deadline: today, estimateMin: 25, startTime: '10:30' }))
    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '' } })
    fireEvent.blur(screen.getByLabelText('Start time'))
    expect(lastPatch()).toEqual({ startTime: null })
  })

  it('Repeat needs a date: disabled with a hint while the task has none', async () => {
    open()
    expect(screen.getByLabelText('Repeat')).toBeDisabled()
    expect(screen.getByText('Set a date to repeat')).toBeInTheDocument()
    cleanup()
    open(task({ deadline: addDays(today, 3), estimateMin: 25, limitMin: 19 }))
    expect(screen.getByLabelText('Repeat')).toBeEnabled()
    expect(screen.queryByText('Set a date to repeat')).toBeNull()
    await userEvent.selectOptions(screen.getByLabelText('Repeat'), 'Weekly')
    expect(lastPatch()).toEqual({ repeat: 'weekly' })
  })

  it('Repeat on certain days: starts with the day of the task, and the last one stays', async () => {
    const day = '2030-01-02' // a Wednesday
    const t = task({ targetDate: day, estimateMin: 25, limitMin: 19 })
    open(t)
    await userEvent.selectOptions(screen.getByLabelText('Repeat'), 'On certain days')
    expect(lastPatch()).toEqual({ repeat: 'on 3' })
    cleanup()
    open({ ...t, repeat: 'on 3' })
    expect(screen.getByLabelText('Repeat')).toHaveValue('days')
    expect(screen.getByRole('button', { name: 'Wed' })).toBeDisabled()
    expect(screen.getByText('Next after this one: Jan 9, 2030')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Fri' }))
    expect(lastPatch()).toEqual({ repeat: 'on 3,5' })
  })

  it('Repeat every few: the number and the unit', async () => {
    open(task({ targetDate: '2030-01-02', estimateMin: 25, limitMin: 19, repeat: '2 weeks' }))
    expect(screen.getByLabelText('Repeat')).toHaveValue('every')
    const n = screen.getByLabelText('How many')
    vi.mocked(updateTask).mockClear()
    await userEvent.clear(n)
    expect(screen.getByText('Enter 1 to 99.')).toBeInTheDocument()
    expect(updateTask).not.toHaveBeenCalled()
    await userEvent.type(n, '3')
    expect(lastPatch()).toEqual({ repeat: '3 weeks' })
    await userEvent.selectOptions(screen.getByLabelText('Unit'), 'months')
    expect(lastPatch()).toEqual({ repeat: '2 months' }) // the stored task here still says 2
  })

  it('clearing the last date also turns repeat off in the same write', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    open(task({ deadline: addDays(today, 3), estimateMin: 25, limitMin: 19, repeat: 'weekly' }))
    setDate('Deadline', '')
    act(() => vi.advanceTimersByTime(2000))
    expect(updateTask).toHaveBeenCalledTimes(1)
    expect(lastPatch()).toEqual({ deadline: null, repeat: 'none' })
  })

  it('Delete offers "Task deleted" with Undo, which restores the task', async () => {
    open()
    await userEvent.click(chip('Delete'))
    expect(useToastStore.getState().message).toBe('Task deleted')
    act(() => useToastStore.getState().action!.run())
    expect(restoreTask).toHaveBeenCalledWith(expect.anything(), 't1')
  })

  it('Delete trashes the task and goes back to the list on the same tab', async () => {
    open(task(), '/tasks/t1?tab=done')
    await userEvent.click(chip('Delete'))
    expect(trashTask).toHaveBeenCalledTimes(1)
    expect(vi.mocked(trashTask).mock.calls[0][1]).toBe('t1')
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/tasks\?tab=done$/)
  })

  it('clearing the last date disables Repeat at once, before the write, and a flush never leaves a repeat without a date', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    open(task({ deadline: addDays(today, 3), estimateMin: 25, limitMin: 19, repeat: 'weekly' }))
    setDate('Deadline', '')
    expect(screen.getByLabelText('Repeat')).toBeDisabled()
    flushAll()
    expect(lastPatch()).toEqual({ deadline: null, repeat: 'none' })
  })

  it('a remote title change drops a pending local title that went back to the stored one', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const t = task({ title: 'Mine' })
    open(t)
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Mine 2' } })
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Mine' } })
    act(() => useTasksStore.setState({ tasks: [{ ...t, title: 'Theirs' }] }))
    expect(screen.getByLabelText('Title')).toHaveValue('Theirs')
    act(() => vi.advanceTimersByTime(2000))
    expect(updateTask).not.toHaveBeenCalled()
  })

  it('Close and Delete go back when there is in-app history', async () => {
    const at = (path: string) => {
      act(() => useTasksStore.setState({ tasks: [task()] }))
      render(
        <MemoryRouter initialEntries={['/calendar', path]} initialIndex={1}>
          <Routes>
            <Route path="/tasks/:id?" element={<TasksView />} />
            <Route path="*" element={null} />
          </Routes>
          <Where />
        </MemoryRouter>,
      )
    }
    at('/tasks/t1?tab=nodate')
    await userEvent.click(chip('Close'))
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/calendar$/)
    cleanup()
    at('/tasks/t1?tab=nodate')
    await userEvent.click(chip('Delete'))
    expect(trashTask).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/calendar$/)
  })

  it('switching tab or task while the editor is open does not stack history, so Close still leaves', async () => {
    act(() => useTasksStore.setState({ tasks: [task(), task({ id: 't2', title: 'Other' })] }))
    render(
      <MemoryRouter initialEntries={['/calendar', '/tasks/t1?tab=nodate']} initialIndex={1}>
        <Routes>
          <Route path="/tasks/:id?" element={<TasksView />} />
          <Route path="*" element={null} />
        </Routes>
        <Where />
      </MemoryRouter>,
    )
    await userEvent.click(screen.getByRole('tab', { name: /Done/ }))
    await userEvent.click(screen.getByRole('tab', { name: /No date/ }))
    await userEvent.click(screen.getByRole('link', { name: 'Other' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/tasks/t2?tab=nodate')
    await userEvent.click(chip('Close'))
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/calendar$/)
  })

  it('opened directly, Close still reaches the list after a tab switch replaced the entry', async () => {
    open(task(), '/tasks/t1?tab=nodate')
    await userEvent.click(screen.getByRole('tab', { name: /Done/ }))
    await userEvent.click(chip('Close'))
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/tasks\?tab=done$/)
  })

  it('shows Open note for a live page and "Note is in Trash" for a trashed one', () => {
    usePagesStore.setState({ pages: [{ id: 'p1', title: 'P', content: '', parentId: null, order: 0, updatedAt: 0, syncedAt: null, deletedAt: 1 }] })
    const ed = open(task({ pageId: 'p1' }))
    expect(ed.getByText('Note is in Trash')).toBeInTheDocument()
    expect(ed.queryByRole('link', { name: 'Open note' })).toBeNull()
  })

  describe('estimate learning', () => {
    // 5 done tasks that took 1.4x their estimate.
    const history = Array.from({ length: 5 }, (_, i) =>
      task({ id: `d${i}`, title: `Done ${i}`, status: 'done', completedAt: 1000 + i, estimateMin: 10, actualMin: 14 }))

    it('at ratio 1.4 the limit stops tightening and the editor says why', async () => {
      act(() => useTasksStore.setState({ tasks: [task(), ...history] }))
      render(
        <MemoryRouter initialEntries={['/tasks/t1?tab=nodate']}>
          <Routes><Route path="/tasks/:id?" element={<TasksView />} /></Routes>
        </MemoryRouter>,
      )
      await userEvent.click(chip('60 min'))
      expect(screen.getByLabelText('Time limit (min)')).toHaveValue('60')
      expect(screen.getByText('Your tasks usually take 1.4x your estimate.')).toBeInTheDocument()
    })

    it('without enough history the pct applies and no message shows', async () => {
      open()
      await userEvent.click(chip('60 min'))
      expect(screen.getByLabelText('Time limit (min)')).toHaveValue('45')
      expect(screen.queryByText(/Your tasks usually take/)).toBeNull()
    })
  })

  it('an open task has a Start button', () => {
    const ed = open(task({ estimateMin: 25, limitMin: 19 }))
    expect(ed.getByRole('button', { name: 'Start' })).toBeEnabled()
  })

  describe('new task draft at /tasks/new?deadline=', () => {
    const deadline = addDays(today, 10)
    const openNew = (path = `/tasks/new?deadline=${deadline}`) => {
      render(
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/tasks/:id?" element={<TasksView />} />
          </Routes>
          <Where />
        </MemoryRouter>,
      )
    }
    const saveBtn = () => screen.getByRole('button', { name: 'Save' })

    it('shows the deadline and a suggested target, with Save disabled and nothing created', () => {
      openNew()
      expect(screen.getByLabelText('Deadline')).toHaveValue(deadline)
      expect(screen.getByLabelText('Target date')).toHaveValue(addDays(today, 5))
      expect(saveBtn()).toBeDisabled()
      expect(createTask).not.toHaveBeenCalled()
      expect(updateTask).not.toHaveBeenCalled()
    })

    it('Save stays disabled until there is a title and an estimate, then creates once and opens the new id', async () => {
      openNew()
      await userEvent.type(screen.getByLabelText('Title'), 'Plan trip')
      expect(saveBtn()).toBeDisabled()
      await userEvent.click(chip('60 min'))
      expect(saveBtn()).toBeEnabled()
      expect(createTask).not.toHaveBeenCalled()
      await userEvent.click(saveBtn())
      expect(createTask).toHaveBeenCalledTimes(1)
      expect(vi.mocked(createTask).mock.calls[0][1]).toMatchObject({
        title: 'Plan trip', deadline, targetDate: addDays(today, 5), estimateMin: 60, limitMin: 45,
      })
      expect(screen.getByTestId('where')).toHaveTextContent(/^\/tasks\/new-task/)
      // The new task reaches the store a moment later: no "Task not found" flash meanwhile.
      expect(screen.queryByText('Task not found')).toBeNull()
      expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument()
    })

    it('opened directly, Save then Close reaches the list (the replaced entry has no history)', async () => {
      openNew()
      act(() => useTasksStore.setState({ tasks: [task({ id: 'new-task', title: 'Plan trip' })] }))
      fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Plan trip' } })
      await userEvent.click(chip('60 min'))
      await userEvent.click(saveBtn())
      expect(screen.getByTestId('where')).toHaveTextContent(/^\/tasks\/new-task/)
      await userEvent.click(chip('Close'))
      expect(screen.getByTestId('where')).toHaveTextContent(/^\/tasks\?tab=today$/)
    })

    it('a blank title keeps Save disabled even with an estimate', async () => {
      openNew()
      await userEvent.type(screen.getByLabelText('Title'), '   ')
      await userEvent.click(chip('25 min'))
      expect(saveBtn()).toBeDisabled()
    })

    it('holds the reminder in the draft and passes it to createTask', async () => {
      openNew()
      await userEvent.type(screen.getByLabelText('Title'), 'Plan trip')
      await userEvent.click(chip('60 min'))
      const input = screen.getByLabelText('Remind me')
      fireEvent.change(input, { target: { value: '2030-12-17T09:00' } })
      fireEvent.blur(input)
      expect(updateTask).not.toHaveBeenCalled()
      await userEvent.click(saveBtn())
      expect(vi.mocked(createTask).mock.calls[0][1]).toMatchObject({ reminderAt: new Date(2030, 11, 17, 9, 0).getTime() })
    })

    it('a past reminder typed in the draft blocks Save with the message', async () => {
      openNew()
      await userEvent.type(screen.getByLabelText('Title'), 'Plan trip')
      await userEvent.click(chip('60 min'))
      const input = screen.getByLabelText('Remind me')
      fireEvent.change(input, { target: { value: '2020-12-17T09:00' } })
      fireEvent.blur(input)
      expect(screen.getByRole('alert')).toHaveTextContent('Pick a time in the future.')
      expect(saveBtn()).toBeDisabled()
      expect(createTask).not.toHaveBeenCalled()
    })

    it('Cancel creates nothing and leaves the route', async () => {
      openNew()
      await userEvent.type(screen.getByLabelText('Title'), 'x')
      await userEvent.click(chip('Cancel'))
      expect(createTask).not.toHaveBeenCalled()
      expect(updateTask).not.toHaveBeenCalled()
      expect(screen.getByTestId('where').textContent).not.toMatch(/^\/tasks\/new/)
    })

    it('a missing or malformed deadline gives an undated draft', () => {
      openNew('/tasks/new?deadline=garbage')
      expect(screen.getByLabelText('Deadline')).toHaveValue('')
    })

    it('a title param pre-fills the title (Split the task)', () => {
      openNew(`/tasks/new?deadline=${deadline}&title=${encodeURIComponent('Write report (part 2)')}`)
      expect(screen.getByLabelText('Title')).toHaveValue('Write report (part 2)')
      expect(screen.getByLabelText('Deadline')).toHaveValue(deadline)
      expect(screen.getByRole('button', { name: '25 min', pressed: false })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Start' })).toBeNull()
    })
  })
})

describe('subtasks', () => {
  const two = { a: { title: 'Book', done: true, order: 1 }, b: { title: 'Pack', done: false, order: 2 } }
  const calls = () => vi.mocked(patchSubtask).mock.calls.map((c) => c.slice(2))
  const add = () => screen.getByRole('textbox', { name: 'Add a subtask' })

  it('Enter adds one after the others and stays in the box; leaving the box adds what is typed', async () => {
    open(task({ subtasks: two }))
    await userEvent.type(add(), 'Eat{Enter}Sleep')
    expect(add()).toHaveFocus()
    await userEvent.tab()
    expect(calls()).toEqual([[expect.any(String), { title: 'Eat', done: false, order: 3 }], [expect.any(String), { title: 'Sleep', done: false, order: 4 }]])
  })
  it('a pasted list makes one per line; one line is pasted as text', async () => {
    open()
    await userEvent.click(add())
    await userEvent.paste('Eggs')
    expect(patchSubtask).not.toHaveBeenCalled()
    await userEvent.clear(add())
    await userEvent.paste('Eggs\n\n  Milk\r\nRice\n')
    expect(calls().map(([, v]) => (v as { title: string }).title)).toEqual(['Eggs', 'Milk', 'Rice'])
  })
  it('changes only what was changed; an emptied title keeps the old one', async () => {
    open(task({ subtasks: two }))
    const pack = screen.getByRole('textbox', { name: 'Subtask: Pack' })
    await userEvent.type(pack, ' bags')
    await userEvent.tab()
    expect(calls()).toEqual([['b', { title: 'Pack bags' }]])
    await userEvent.clear(pack)
    await userEvent.tab()
    expect(pack).toHaveValue('Pack')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Done: Book' }))
    expect(calls().slice(1)).toEqual([['a', { done: false }]])
  })
  it('deletes with Undo, and text being changed does not bring it back', async () => {
    open(task({ subtasks: two }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Subtask: Pack' }), '{Backspace}{Backspace}{Backspace}{Backspace}{Backspace}')
    act(() => useTasksStore.setState({ tasks: [task({ subtasks: { a: two.a } })] }))
    expect(calls()).toEqual([['b', null]])
    act(() => useToastStore.getState().action!.run())
    expect(calls()[1]).toEqual(['b', two.b])
  })
  it('text in the box is kept when the app closes the page or logs out', async () => {
    open()
    await userEvent.type(add(), 'Eat')
    act(() => flushAll())
    expect(calls()).toHaveLength(1)
    cleanup()
    expect(calls()).toHaveLength(1)
  })
  it('a new task is saved with them, also the one still in the box', async () => {
    open(task(), `/tasks/new?tab=nodate`)
    await userEvent.type(screen.getByLabelText('Title'), 'Trip')
    await userEvent.click(chip('30 min'))
    await userEvent.type(add(), 'Book{Enter}Pack')
    await userEvent.click(chip('Save'))
    expect(patchSubtask).not.toHaveBeenCalled()
    const { subtasks } = vi.mocked(createTask).mock.calls[0][1]
    expect(Object.values(subtasks!)).toEqual([{ title: 'Book', done: false, order: 1 }, { title: 'Pack', done: false, order: 2 }])
  })
  it('Esc closes the task and keeps what was typed', async () => {
    open(task({ subtasks: two }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Subtask: Pack' }), '!{Escape}')
    expect(screen.getByTestId('where').textContent).toBe('/tasks?tab=nodate')
    expect(calls()).toEqual([['b', { title: 'Pack!' }]])
  })
})

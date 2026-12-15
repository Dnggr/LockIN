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
  updateTask: vi.fn(),
  setTaskDone: vi.fn(),
  trashTask: vi.fn(),
  restoreTask: vi.fn(),
}))
vi.mock('../../src/notes/pagesRepo', () => ({
  listenLocalPages: vi.fn(),
  listenRemoteChanges: vi.fn(),
}))

import { createTask, trashTask, updateTask } from '../../src/tasks/tasksRepo'
import { useTasksStore } from '../../src/tasks/tasksStore'
import { usePagesStore } from '../../src/notes/pagesStore'
import { usePrefsStore } from '../../src/settings/prefsStore'
import { TasksView } from '../../src/tasks/TasksView'
import { addDays, todayStr } from '../../src/tasks/dates'
import { TITLE_MAX, type Task } from '../../src/tasks/taskModel'
import { flushAll } from '../../src/sync/flushRegistry'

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
  useTasksStore.setState({ uid: 'u1', loaded: true, serverSynced: true, tasks: [] })
  usePagesStore.setState({ uid: 'u1', loaded: true, serverSynced: true, pages: [] })
  usePrefsStore.setState({ uid: 'u1', prefs: { parkinsonPct: 75, weekStart: 1 } })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('TaskEditor', () => {
  it('opening a task writes nothing', () => {
    open(task({ deadline: addDays(today, 3), estimateMin: 60, limitMin: 45 }))
    expect(updateTask).not.toHaveBeenCalled()
  })

  it('a deadline 10 days out pre-fills the target to day 5, and "No target" clears it', async () => {
    open()
    setDate('Deadline', addDays(today, 10))
    expect(screen.getByLabelText('Target date')).toHaveValue(addDays(today, 5))
    expect(screen.getByText('Suggested: halfway to the deadline')).toBeInTheDocument()
    await userEvent.click(chip('No target'))
    expect(screen.getByLabelText('Target date')).toHaveValue('')
    expect(screen.queryByText('Suggested: halfway to the deadline')).toBeNull()
    // "No target" sticks: a later deadline change does not suggest again.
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
    usePrefsStore.setState({ prefs: { parkinsonPct: 50, weekStart: 1 } })
    open()
    await userEvent.click(chip('60 min'))
    expect(screen.getByLabelText('Time limit (min)')).toHaveValue('30')
    await userEvent.click(chip('90 min'))
    expect(screen.getByLabelText('Time limit (min)')).toHaveValue('45')
    fireEvent.change(screen.getByLabelText('Time limit (min)'), { target: { value: '50' } })
    await userEvent.click(chip('25 min'))
    expect(screen.getByLabelText('Time limit (min)')).toHaveValue('50')
    expect(lastPatch()).toEqual({ deadline: null, targetDate: null, estimateMin: 25, limitMin: 50 })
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
    expect(screen.getByText('Over 90 minutes. Consider splitting it into smaller tasks.')).toBeInTheDocument()
    expect(lastPatch()).toEqual({ deadline: null, targetDate: null, estimateMin: 120, limitMin: 90 })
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

  it('clearing the last date also turns repeat off in the same write', () => {
    open(task({ deadline: addDays(today, 3), estimateMin: 25, limitMin: 19, repeat: 'weekly' }))
    setDate('Deadline', '')
    expect(updateTask).toHaveBeenCalledTimes(1)
    expect(lastPatch()).toEqual({ deadline: null, targetDate: null, estimateMin: 25, limitMin: 19, repeat: 'none' })
  })

  it('Delete trashes the task and goes back to the list on the same tab', async () => {
    open(task(), '/tasks/t1?tab=done')
    await userEvent.click(chip('Delete'))
    expect(trashTask).toHaveBeenCalledTimes(1)
    expect(vi.mocked(trashTask).mock.calls[0][1]).toBe('t1')
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/tasks\?tab=done$/)
  })

  it('shows Open note for a live page and "Note is in Trash" for a trashed one', () => {
    usePagesStore.setState({ pages: [{ id: 'p1', title: 'P', content: '', parentId: null, order: 0, updatedAt: 0, syncedAt: null, deletedAt: 1 }] })
    const ed = open(task({ pageId: 'p1' }))
    expect(ed.getByText('Note is in Trash')).toBeInTheDocument()
    expect(ed.queryByRole('link', { name: 'Open note' })).toBeNull()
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
    })

    it('a blank title keeps Save disabled even with an estimate', async () => {
      openNew()
      await userEvent.type(screen.getByLabelText('Title'), '   ')
      await userEvent.click(chip('25 min'))
      expect(saveBtn()).toBeDisabled()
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
  })
})

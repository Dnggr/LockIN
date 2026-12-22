import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({
  syncTracker: { run: vi.fn(), notifyPending: vi.fn() },
  isOnline: () => true,
}))
vi.mock('../../src/focus/focusRepo', () => ({ recordSession: vi.fn() }))
vi.mock('../../src/tasks/tasksRepo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/tasks/tasksRepo')>()),
  setTaskDone: vi.fn(),
}))

import { FocusBar } from '../../src/focus/FocusBar'
import { FocusView } from '../../src/focus/FocusView'
import { toggleDone } from '../../src/tasks/TaskRow'
import { StartButton } from '../../src/focus/StartButton'
import { useFocusStore } from '../../src/focus/focusStore'
import { TIMER_KEY, useTimerStore } from '../../src/focus/timerStore'
import { useTasksStore } from '../../src/tasks/tasksStore'
import type { Task } from '../../src/tasks/taskModel'
import { recordSession } from '../../src/focus/focusRepo'
import { setTaskDone } from '../../src/tasks/tasksRepo'

const MIN = 60_000
const T0 = 1_700_000_000_000
const task = (patch: Partial<Task> = {}): Task => ({
  id: 't1', title: 'Write report', notes: '', priority: 0, deadline: '2026-12-20', targetDate: null, estimateMin: 25,
  limitMin: 25, actualMin: null, status: 'open', reminderAt: null, repeat: 'none', pageId: null, seriesId: null,
  completedAt: null, updatedAt: 0, syncedAt: null, deletedAt: null, ...patch,
})

function Where() {
  const l = useLocation()
  return <div data-testid="where">{l.pathname + l.search}</div>
}

const show = () =>
  render(
    <MemoryRouter initialEntries={['/']}>
      <FocusBar />
      <Where />
    </MemoryRouter>,
  )
const bar = () => screen.getByRole('region', { name: 'Focus timer' })
const btn = (name: string) => screen.getByRole('button', { name })
const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms))

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  vi.setSystemTime(T0)
  useTasksStore.setState({ uid: 'u1', loaded: true, serverSynced: true, tasks: [task()] })
  act(() => useTimerStore.getState().startTask(task()))
})
afterEach(() => {
  cleanup()
  act(() => useTimerStore.setState({ timer: null }))
  localStorage.removeItem(TIMER_KEY)
  vi.useRealTimers()
})

describe('FocusBar', () => {
  it('is hidden without a timer', () => {
    act(() => useTimerStore.setState({ timer: null }))
    show()
    expect(screen.queryByRole('region', { name: 'Focus timer' })).toBeNull()
  })

  it('counts down, holds while paused, and prompts when time is up', () => {
    show()
    expect(bar()).toHaveTextContent('Write report')
    expect(bar()).toHaveTextContent('25:00')
    advance(10 * MIN)
    expect(bar()).toHaveTextContent('15:00')
    fireEvent.click(btn('Pause'))
    advance(5 * MIN)
    expect(bar()).toHaveTextContent('15:00')
    fireEvent.click(btn('Resume'))
    expect(btn('Finish early')).toBeInTheDocument()
    expect(btn('Stop')).toBeInTheDocument()
    advance(15 * MIN)
    expect(bar()).toHaveTextContent("Time's up.")
    expect(btn('Done')).toBeInTheDocument()
    expect(btn('+10 min')).toBeInTheDocument()
    expect(btn('Split the task')).toBeInTheDocument()
  })

  it("Stop is there when time is up, also after +10 min, and keeps the task open", () => {
    show()
    advance(25 * MIN)
    fireEvent.click(btn('+10 min'))
    advance(10 * MIN)
    expect(bar()).toHaveTextContent("Time's up.")
    fireEvent.click(btn('Stop'))
    expect(recordSession).toHaveBeenCalled()
    expect(setTaskDone).not.toHaveBeenCalled()
    expect(screen.queryByRole('region', { name: 'Focus timer' })).toBeNull()
  })

  it('+10 min is offered once', () => {
    show()
    advance(25 * MIN)
    fireEvent.click(btn('+10 min'))
    expect(bar()).toHaveTextContent('10:00')
    expect(screen.queryByRole('button', { name: '+10 min' })).toBeNull()
    advance(10 * MIN)
    expect(bar()).toHaveTextContent("Time's up.")
    expect(btn('Done')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '+10 min' })).toBeNull()
  })

  it('Done records the time and marks the task done', () => {
    show()
    advance(25 * MIN)
    fireEvent.click(btn('Done'))
    expect(recordSession).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ taskId: 't1', minutes: 25 }))
    expect(setTaskDone).toHaveBeenCalled()
    expect(screen.queryByRole('region', { name: 'Focus timer' })).toBeNull()
  })

  it('Done, Split the task and Finish early wait until the tasks have loaded', () => {
    act(() => useTasksStore.setState({ loaded: false, tasks: [] }))
    show()
    expect(btn('Finish early')).toBeDisabled()
    expect(btn('Stop')).toBeEnabled()
    advance(25 * MIN)
    expect(btn('Done')).toBeDisabled()
    expect(btn('Split the task')).toBeDisabled()
    act(() => useTasksStore.setState({ loaded: true, tasks: [task()] }))
    expect(btn('Done')).toBeEnabled()
    expect(btn('Split the task')).toBeEnabled()
  })

  it('ticking the timed task done ends the timer and records the time once (F2b)', () => {
    show()
    advance(10 * MIN)
    act(() => toggleDone(task(), true))
    expect(useTimerStore.getState().timer).toBeNull()
    expect(recordSession).toHaveBeenCalledTimes(1)
    expect(recordSession).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ taskId: 't1', minutes: 10 }))
    expect(setTaskDone).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('region', { name: 'Focus timer' })).toBeNull()
  })

  it('ticking another task done leaves the timer running', () => {
    act(() => toggleDone(task({ id: 't2' }), true))
    expect(useTimerStore.getState().timer).not.toBeNull()
    expect(recordSession).not.toHaveBeenCalled()
  })

  it('Split the task opens a part 2 draft with the same deadline', () => {
    show()
    advance(25 * MIN)
    fireEvent.click(btn('Split the task'))
    expect(screen.getByTestId('where')).toHaveTextContent(
      `/tasks/new?deadline=2026-12-20&title=${encodeURIComponent('Write report (part 2)')}`,
    )
  })

  it('Split without a deadline leaves the param out', () => {
    act(() => useTasksStore.setState({ tasks: [task({ deadline: null })] }))
    show()
    advance(25 * MIN)
    fireEvent.click(btn('Split the task'))
    expect(screen.getByTestId('where')).toHaveTextContent(`/tasks/new?title=${encodeURIComponent('Write report (part 2)')}`)
  })

  it('shows h:mm:ss from one hour', () => {
    act(() => useTimerStore.setState({ timer: null }))
    act(() => useTimerStore.getState().startTask(task({ limitMin: 90 })))
    show()
    expect(bar()).toHaveTextContent('1:30:00')
  })
})

describe('StartButton', () => {
  it('reads Timer running on the timed task and is disabled (R5)', () => {
    render(<StartButton task={task({ id: 't1' })} />)
    expect(screen.getByRole('button', { name: 'Timer running' })).toBeDisabled()
  })

  it('reads Timer paused on the timed task while the timer is paused (M4)', () => {
    act(() => useTimerStore.getState().pause())
    render(<StartButton task={task({ id: 't1' })} />)
    expect(screen.getByRole('button', { name: 'Timer paused' })).toBeDisabled()
  })

  it('reads Start, disabled, on another task while the timer runs', () => {
    render(<StartButton task={task({ id: 't2' })} />)
    const b = screen.getByRole('button', { name: 'Start' })
    expect(b).toBeDisabled()
    expect(b).toHaveAttribute('title', 'Another timer is running')
  })

  it('reads Start, disabled, on another task while the timer is paused', () => {
    act(() => useTimerStore.getState().pause())
    render(<StartButton task={task({ id: 't2' })} />)
    const b = screen.getByRole('button', { name: 'Start' })
    expect(b).toBeDisabled()
    expect(b).toHaveAttribute('title', 'Another timer is running')
  })

  it('reads Start, disabled, on every task while a Pomodoro runs', () => {
    act(() => useTimerStore.setState({ timer: null }))
    act(() => useTimerStore.getState().startPomodoro())
    render(<StartButton task={task({ id: 't1' })} />)
    const b = screen.getByRole('button', { name: 'Start' })
    expect(b).toBeDisabled()
    expect(b).toHaveAttribute('title', 'Another timer is running')
  })

  it('starts the task, and is hidden for a done task', () => {
    act(() => useTimerStore.setState({ timer: null }))
    const { rerender } = render(<StartButton task={task({ id: 't2', title: 'Other' })} />)
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    expect(useTimerStore.getState().timer).toMatchObject({ taskId: 't2', title: 'Other' })
    rerender(<StartButton task={task({ id: 't2', status: 'done' })} />)
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('FocusView summary', () => {
  beforeEach(() => { act(() => useTimerStore.setState({ timer: null })) })
  const session = (id: string, startedAt: number, minutes: number) => ({ id, taskId: null, startedAt, endedAt: startedAt + minutes * MIN, minutes })
  it('shows no summary text until the sessions have loaded', () => {
    useFocusStore.setState({ loaded: false, serverSynced: false, sessions: [] })
    render(<FocusView />)
    expect(screen.queryByText('No focus sessions today.')).toBeNull()
    act(() => useFocusStore.setState({ loaded: true, serverSynced: true }))
    expect(screen.getByText('No focus sessions today.')).toBeInTheDocument()
  })
  it('says there are no sessions today', () => {
    useFocusStore.setState({ loaded: true, serverSynced: true, sessions: [] })
    render(<FocusView />)
    expect(screen.getByText('No focus sessions today.')).toBeInTheDocument()
  })
  it("counts only today's sessions and sums their minutes", () => {
    const noon = new Date(2026, 11, 16, 12, 0, 0).getTime()
    vi.setSystemTime(noon)
    useFocusStore.setState({ loaded: true, serverSynced: true, sessions: [session('a', noon - 3_600_000, 25), session('b', noon - 7_200_000, 25), session('old', noon - 86_400_000 * 2, 60)] })
    render(<FocusView />)
    expect(screen.getByText('Today: 2 sessions · 0 h 50 min focused')).toBeInTheDocument()
  })
  it('uses the singular for one session', () => {
    const noon = new Date(2026, 11, 16, 12, 0, 0).getTime()
    vi.setSystemTime(noon)
    useFocusStore.setState({ loaded: true, serverSynced: true, sessions: [session('a', noon - 3_600_000, 95)] })
    render(<FocusView />)
    expect(screen.getByText('Today: 1 session · 1 h 35 min focused')).toBeInTheDocument()
  })
})

describe('FocusView', () => {
  it('shows the clock only: the controls live in the bar, so there is no second set (M4)', () => {
    render(<FocusView />)
    const running = screen.getByLabelText('Running timer')
    expect(within(running).queryAllByRole('button')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Timer running' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Start Pomodoro' })).toBeNull()
    act(() => useTimerStore.getState().pause())
    expect(within(running).getByText(/Paused/)).toBeInTheDocument()
    act(() => useTimerStore.getState().finish('stop'))
    expect(screen.getByRole('button', { name: 'Start Pomodoro' })).toBeEnabled()
  })

  it('does not say there are no sessions while one is running (M4)', () => {
    useFocusStore.setState({ loaded: true, serverSynced: true, sessions: [] })
    render(<FocusView />)
    expect(screen.queryByText('No focus sessions today.')).toBeNull()
    expect(screen.getByText('A session is running.')).toBeInTheDocument()
  })
})

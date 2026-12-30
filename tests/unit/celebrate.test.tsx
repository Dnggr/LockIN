import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({ syncTracker: { run: vi.fn(), notifyPending: vi.fn() }, isOnline: vi.fn(() => true) }))
vi.mock('../../src/tasks/tasksRepo', async (o) => ({ ...(await o<typeof import('../../src/tasks/tasksRepo')>()), setTaskDone: vi.fn() }))
vi.mock('../../src/motivation/habitsRepo', () => ({ setCheckin: vi.fn(), trashHabit: vi.fn(), updateHabit: vi.fn() }))
vi.mock('../../src/motivation/goalsRepo', () => ({ addToGoal: vi.fn(), trashGoal: vi.fn(), updateGoal: vi.fn() }))
vi.mock('../../src/health/healthRepo', async (o) => ({ ...(await o<typeof import('../../src/health/healthRepo')>()), addWater: vi.fn() }))
vi.mock('../../src/focus/focusRepo', () => ({ recordSession: vi.fn() }))
vi.mock('../../src/ui/effects', () => ({ burst: vi.fn(), confetti: vi.fn(), play: vi.fn() }))

import { createTimerStore } from '../../src/focus/timerStore'
import { WaterControl } from '../../src/health/WaterControl'
import { useHealthStore } from '../../src/health/healthStore'
import { GoalList } from '../../src/motivation/GoalList'
import { HabitList } from '../../src/motivation/HabitList'
import { useMotivationStore } from '../../src/motivation/motivationStore'
import { addDays, todayStr } from '../../src/tasks/dates'
import type { Task } from '../../src/tasks/taskModel'
import { toggleDone } from '../../src/tasks/TaskRow'
import { useTasksStore } from '../../src/tasks/tasksStore'
import { celebrate, setEffectSound } from '../../src/ui/celebrate'
import { burst, confetti, play } from '../../src/ui/effects'

const today = todayStr()
const task = (p: Partial<Task> = {}): Task => ({
  id: 't1', title: 'A', notes: '', priority: 0, deadline: today, targetDate: null, estimateMin: null, limitMin: null, actualMin: null, status: 'open',
  reminderAt: null, repeat: 'none', pageId: null, seriesId: null, completedAt: null, updatedAt: 0, syncedAt: null, deletedAt: null, ...p,
})
/** The effects are loaded on demand: let that finish. */
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)) })
const box = () => { const el = document.createElement('i'); el.getBoundingClientRect = () => ({ left: 10, top: 20, width: 16, height: 16 }) as DOMRect; return el }

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  document.documentElement.dataset.motion = 'on'
  useTasksStore.setState({ uid: 'u', loaded: true, serverSynced: true, tasks: [] })
})
afterEach(() => { cleanup(); vi.useRealTimers(); delete document.documentElement.dataset.motion })

describe('celebrate', () => {
  it('small is a burst at the box, big adds confetti; no sound until it is turned on', async () => {
    celebrate('small', box())
    await settle()
    expect(burst).toHaveBeenCalledWith(18, 28)
    expect(confetti).not.toHaveBeenCalled()
    celebrate('big')
    await settle()
    expect(confetti).toHaveBeenCalledOnce()
    expect(play).not.toHaveBeenCalled()
  })
  it('Reduced and Off draw nothing; the sound follows its own setting', async () => {
    setEffectSound(true)
    for (const m of ['reduced', 'off']) {
      document.documentElement.dataset.motion = m
      celebrate('big', box())
    }
    await settle()
    expect(burst).not.toHaveBeenCalled()
    expect(confetti).not.toHaveBeenCalled()
    expect(play).toHaveBeenCalledTimes(2)
    celebrate('big', null, true)
    await settle()
    expect(play).toHaveBeenCalledTimes(2)
  })
})

describe('tasks', () => {
  const tick = async (t: Task, ...others: Task[]) => { useTasksStore.setState({ tasks: [t, ...others] }); toggleDone(t, true); await settle() }
  it('confetti only for the last one of today', async () => {
    await tick(task(), task({ id: 't2' }))
    expect(confetti).not.toHaveBeenCalled()
    await tick(task(), task({ id: 't2', deadline: addDays(today, 1) }), task({ id: 't3', status: 'done' }))
    expect(confetti).toHaveBeenCalledOnce()
  })
  it('one without a date is not the last of today', async () => {
    await tick(task({ deadline: null }))
    expect(confetti).not.toHaveBeenCalled()
  })
  it('unticking celebrates nothing', async () => {
    const t = task({ status: 'done' })
    useTasksStore.setState({ tasks: [t] })
    toggleDone(t, false)
    await settle()
    expect(confetti).not.toHaveBeenCalled()
    expect(burst).not.toHaveBeenCalled()
  })
})

describe('habits, goals, water, focus', () => {
  const habit = (days: number) => ({
    id: 'h', name: 'Read', days: [0, 1, 2, 3, 4, 5, 6], createdAt: new Date(2020, 0, 1).getTime(), deletedAt: null,
    checkins: Object.fromEntries(Array.from({ length: days }, (_, i) => [addDays(today, -1 - i), true as const])),
  })
  it('a flame from 7 days on; reaching 7, 30 or 100 is a big moment', async () => {
    for (const [before, flame, big] of [[4, null, 0], [6, null, 1], [7, '7', 1], [29, '7', 2], [30, '30', 2], [99, '30', 3], [100, '100', 3]] as const) {
      useMotivationStore.setState({ uid: 'u', loaded: true, habits: [habit(before)] })
      render(<MemoryRouter><HabitList date={today} /></MemoryRouter>)
      expect(document.querySelector('[data-flame]')?.getAttribute('data-flame') ?? null).toBe(flame)
      expect(screen.getByText(`${before} day streak`)).not.toHaveClass('fx-roll')
      fireEvent.click(screen.getByLabelText('Read today'))
      await settle()
      expect(confetti).toHaveBeenCalledTimes(big)
      cleanup()
    }
  })
  it('a streak that changes rolls', () => {
    useMotivationStore.setState({ uid: 'u', loaded: true, habits: [habit(3)] })
    render(<MemoryRouter><HabitList date={today} /></MemoryRouter>)
    act(() => useMotivationStore.setState({ habits: [habit(4)] }))
    expect(screen.getByText('4 day streak')).toHaveClass('fx-roll')
  })
  it('a goal celebrates as it is reached, not past it', async () => {
    const goal = (current: number) => ({ id: 'g', name: 'Books', target: 5, current, unit: '', createdAt: 0, deletedAt: null })
    for (const [current, times] of [[3, 0], [4, 1], [5, 1]] as const) {
      useMotivationStore.setState({ uid: 'u', loaded: true, goals: [goal(current)] })
      render(<MemoryRouter><GoalList /></MemoryRouter>)
      fireEvent.click(screen.getByRole('button', { name: '+1' }))
      await settle()
      expect(confetti).toHaveBeenCalledTimes(times)
      cleanup()
    }
  })
  it('the glass that reaches the water goal', async () => {
    for (const [water, times] of [[6, 0], [7, 1], [8, 1]] as const) {
      useHealthStore.setState({ uid: 'u', byDate: { [today]: { water } } as never })
      render(<WaterControl date={today} />)
      fireEvent.click(screen.getByLabelText('Add a glass'))
      await settle()
      expect(confetti).toHaveBeenCalledTimes(times)
      cleanup()
    }
  })
  it('a whole Pomodoro, without a second sound; not one stopped early or found over later', async () => {
    setEffectSound(true)
    localStorage.removeItem('lockin.timer')
    const store = createTimerStore(localStorage)
    store.getState().startPomodoro()
    store.getState().finish('stop')
    store.getState().startPomodoro()
    store.getState().tick(Date.now() + 5 * 3600_000)
    await settle()
    expect(confetti).not.toHaveBeenCalled()
    store.getState().finish('stop')
    store.getState().startPomodoro()
    store.getState().tick(Date.now() + 25 * 60_000 + 500)
    await settle()
    expect(confetti).toHaveBeenCalledOnce()
    expect(play).not.toHaveBeenCalled()
    store.getState().finish('stop')
  })
})

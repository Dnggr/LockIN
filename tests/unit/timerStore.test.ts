import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  recordSession: vi.fn(),
  setTaskDone: vi.fn(),
  tasks: [] as unknown[],
  uid: 'u1' as string | null,
}))
vi.mock('../../src/focus/focusRepo', () => ({ recordSession: mocks.recordSession }))
vi.mock('../../src/tasks/tasksRepo', () => ({ setTaskDone: mocks.setTaskDone }))
vi.mock('../../src/tasks/tasksStore', () => ({
  useTasksStore: { getState: () => ({ tasks: mocks.tasks, uid: mocks.uid, ctx: () => ({ ctx: true }) }) },
}))

import { createTimerStore, endTimerFor, TIMER_KEY, useTimerStore } from '../../src/focus/timerStore'
import type { Task } from '../../src/tasks/taskModel'

class MemStorage implements Storage {
  m = new Map<string, string>()
  get length() { return this.m.size }
  clear() { this.m.clear() }
  getItem(k: string) { return this.m.get(k) ?? null }
  key(i: number) { return [...this.m.keys()][i] ?? null }
  removeItem(k: string) { this.m.delete(k) }
  setItem(k: string, v: string) { this.m.set(k, v) }
}

const task = { id: 't1', title: 'Write', limitMin: null, estimateMin: 30, status: 'open', deletedAt: null } as Task
const MIN = 60_000

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(1_000_000)
  mocks.recordSession.mockReset()
  mocks.setTaskDone.mockReset()
  mocks.tasks = [task]
  mocks.uid = 'u1'
})

describe('timerStore', () => {
  it('startTask persists and a second store from the same storage resumes it', () => {
    const storage = new MemStorage()
    const a = createTimerStore(storage)
    a.getState().startTask(task)
    expect(JSON.parse(storage.getItem(TIMER_KEY)!)).toMatchObject({ kind: 'task', taskId: 't1', limitMs: 30 * MIN })
    const b = createTimerStore(storage)
    expect(b.getState().timer).toEqual(a.getState().timer)
  })

  it('a second startTask while running leaves the first timer', () => {
    const s = createTimerStore(new MemStorage())
    s.getState().startTask(task)
    const first = s.getState().timer
    s.getState().startTask({ ...task, id: 't2' })
    s.getState().startPomodoro()
    expect(s.getState().timer).toEqual(first)
  })

  it('ignores corrupt stored JSON', () => {
    const storage = new MemStorage()
    storage.setItem(TIMER_KEY, '{nope')
    expect(createTimerStore(storage).getState().timer).toBeNull()
  })

  it('pause, resume and extend persist', () => {
    const storage = new MemStorage()
    const s = createTimerStore(storage)
    s.getState().startTask(task)
    vi.setSystemTime(1_000_000 + 5 * MIN)
    s.getState().pause()
    expect(s.getState().timer!.runningSince).toBeNull()
    expect(s.getState().timer!.elapsedMs).toBe(5 * MIN)
    s.getState().resume()
    expect(s.getState().timer!.runningSince).toBe(1_000_000 + 5 * MIN)
    s.getState().extend()
    expect(s.getState().timer!.limitMs).toBe(40 * MIN)
    expect(JSON.parse(storage.getItem(TIMER_KEY)!).extended).toBe(true)
  })

  it("finish('stop') records and does not mark done", () => {
    const storage = new MemStorage()
    const s = createTimerStore(storage)
    s.getState().startTask(task)
    vi.setSystemTime(1_000_000 + 12 * MIN)
    expect(s.getState().finish('stop')).toBeNull()
    expect(mocks.recordSession).toHaveBeenCalledWith({ ctx: true }, { taskId: 't1', startedAt: 1_000_000, endedAt: 1_000_000 + 12 * MIN, minutes: 12 })
    expect(mocks.setTaskDone).not.toHaveBeenCalled()
    expect(s.getState().timer).toBeNull()
    expect(storage.getItem(TIMER_KEY)).toBeNull()
  })

  it("finish('done') records and marks done with every task id", () => {
    const s = createTimerStore(new MemStorage())
    s.getState().startTask(task)
    vi.setSystemTime(1_000_000 + 12 * MIN)
    expect(s.getState().finish('done')).toBeNull()
    expect(mocks.recordSession).toHaveBeenCalledTimes(1)
    expect(mocks.setTaskDone).toHaveBeenCalledWith({ ctx: true }, task, true, new Set(['t1']))
  })

  it("finish('split') records, marks done and returns splitFrom", () => {
    const s = createTimerStore(new MemStorage())
    s.getState().startTask(task)
    vi.setSystemTime(1_000_000 + 12 * MIN)
    expect(s.getState().finish('split')).toEqual({ splitFrom: task })
    expect(mocks.recordSession).toHaveBeenCalledTimes(1)
    expect(mocks.setTaskDone).toHaveBeenCalledTimes(1)
  })

  it('finish done when the task is gone from the store just records', () => {
    mocks.tasks = []
    const s = createTimerStore(new MemStorage())
    s.getState().startTask(task)
    vi.setSystemTime(1_000_000 + 12 * MIN)
    expect(s.getState().finish('split')).toBeNull()
    expect(mocks.recordSession).toHaveBeenCalledTimes(1)
    expect(mocks.setTaskDone).not.toHaveBeenCalled()
  })

  it.each([
    ['done', { status: 'done' }],
    ['trashed', { deletedAt: 5 }],
  ] as const)("finish('done') on a %s task records the session but does not mark it done again", (_, patch) => {
    mocks.tasks = [{ ...task, ...patch }]
    const s = createTimerStore(new MemStorage())
    s.getState().startTask(task)
    vi.setSystemTime(1_000_000 + 12 * MIN)
    s.getState().finish('done')
    expect(mocks.recordSession).toHaveBeenCalledTimes(1)
    expect(mocks.setTaskDone).not.toHaveBeenCalled()
    expect(s.getState().timer).toBeNull()
  })

  it('endTimerFor stops the timer of that task only, recording it without marking done', () => {
    const s = useTimerStore
    s.getState().startTask(task)
    vi.setSystemTime(1_000_000 + 12 * MIN)
    endTimerFor('other')
    expect(s.getState().timer).not.toBeNull()
    endTimerFor('t1')
    expect(s.getState().timer).toBeNull()
    expect(mocks.recordSession).toHaveBeenCalledTimes(1)
    expect(mocks.setTaskDone).not.toHaveBeenCalled()
    s.getState().startPomodoro()
    endTimerFor('t1')
    expect(s.getState().timer!.kind).toBe('work')
    s.setState({ timer: null })
  })

  it('a pomodoro tick before login (no uid) neither records nor moves on', () => {
    mocks.uid = null
    const s = createTimerStore(new MemStorage())
    s.getState().startPomodoro()
    expect(() => s.getState().tick(1_000_000 + 26 * MIN)).not.toThrow()
    expect(mocks.recordSession).not.toHaveBeenCalled()
    expect(s.getState().timer!.kind).toBe('work')
    mocks.uid = 'u1'
    s.getState().tick(1_000_000 + 26 * MIN)
    expect(s.getState().timer!.kind).toBe('break')
  })

  it('pomodoro tick past 25 min records a null-task session and starts the break at the work end', () => {
    const s = createTimerStore(new MemStorage())
    s.getState().startPomodoro()
    s.getState().tick(1_000_000 + 24 * MIN)
    expect(s.getState().timer!.kind).toBe('work')
    s.getState().tick(1_000_000 + 26 * MIN)
    expect(mocks.recordSession).toHaveBeenCalledWith({ ctx: true }, { taskId: null, startedAt: 1_000_000, endedAt: 1_000_000 + 25 * MIN, minutes: 25 })
    const t = s.getState().timer!
    expect(t.kind).toBe('break')
    expect(t.startedAt).toBe(1_000_000 + 25 * MIN)
    expect(t.limitMs).toBe(5 * MIN)
    s.getState().tick(1_000_000 + 31 * MIN)
    expect(s.getState().timer).toBeNull()
    expect(mocks.recordSession).toHaveBeenCalledTimes(1)
  })

  it('one tick after a long gap runs work and break to the end', () => {
    const s = createTimerStore(new MemStorage())
    s.getState().startPomodoro()
    s.getState().tick(1_000_000 + 120 * MIN)
    expect(s.getState().timer).toBeNull()
    expect(mocks.recordSession).toHaveBeenCalledTimes(1)
  })

  it('finish on pomodoro work records and clears; on break just clears; never setTaskDone', () => {
    const s = createTimerStore(new MemStorage())
    s.getState().startPomodoro()
    vi.setSystemTime(1_000_000 + 10 * MIN)
    expect(s.getState().finish('done')).toBeNull()
    expect(mocks.recordSession).toHaveBeenCalledWith({ ctx: true }, { taskId: null, startedAt: 1_000_000, endedAt: 1_000_000 + 10 * MIN, minutes: 10 })
    expect(s.getState().timer).toBeNull()
    s.getState().startPomodoro()
    s.getState().tick(Date.now() + 26 * MIN)
    mocks.recordSession.mockClear()
    expect(s.getState().finish('stop')).toBeNull()
    expect(mocks.recordSession).not.toHaveBeenCalled()
    expect(s.getState().timer).toBeNull()
    expect(mocks.setTaskDone).not.toHaveBeenCalled()
  })

  it('refreshes now every second only while a timer exists and ticks', () => {
    const s = createTimerStore(new MemStorage())
    s.getState().startPomodoro()
    vi.advanceTimersByTime(3000)
    expect(s.getState().now).toBe(Date.now())
    vi.advanceTimersByTime(26 * 60_000)
    expect(s.getState().timer!.kind).toBe('break')
    vi.advanceTimersByTime(6 * 60_000)
    expect(s.getState().timer).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })
})

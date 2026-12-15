import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({ syncTracker: { run: vi.fn(), notifyPending: vi.fn() }, isOnline: vi.fn(() => true) }))
vi.mock('../../src/sync/collectionSync', () => ({ startCollectionSync: vi.fn() }))

import { startCollectionSync } from '../../src/sync/collectionSync'
import { useTasksStore } from '../../src/tasks/tasksStore'
import type { Task } from '../../src/tasks/taskModel'

const start = vi.mocked(startCollectionSync)
const task = (id: string) => ({ id, title: id }) as Task

beforeEach(() => {
  vi.clearAllMocks()
  start.mockReturnValue(vi.fn())
})

describe('tasksStore', () => {
  it('syncs the tasks collection, loads items and flags serverSynced', () => {
    const stop = useTasksStore.getState().start('u1')
    const opts = start.mock.calls[0][0]
    expect(opts.collection).toBe('tasks')
    expect(opts.toModel).toBeTypeOf('function')
    expect(opts.listenLocal).toBeUndefined()
    ;(opts.onItems as (t: Task[]) => void)([task('a')])
    expect(useTasksStore.getState()).toMatchObject({ loaded: true, serverSynced: false })
    opts.onServerSynced()
    expect(useTasksStore.getState().serverSynced).toBe(true)
    expect(useTasksStore.getState().ctx().uid).toBe('u1')
    stop()
    expect(useTasksStore.getState()).toMatchObject({ tasks: [], loaded: false, serverSynced: false, uid: null })
    expect(() => useTasksStore.getState().ctx()).toThrow()
  })

  it('start again stops the previous session; its stale cleanup leaves the live one alone', () => {
    const un1 = vi.fn()
    const un2 = vi.fn()
    start.mockReturnValueOnce(un1).mockReturnValueOnce(un2)
    const stop1 = useTasksStore.getState().start('u1')
    const stop2 = useTasksStore.getState().start('u2')
    expect(un1).toHaveBeenCalledTimes(1)
    stop1()
    expect(un1).toHaveBeenCalledTimes(1)
    expect(useTasksStore.getState().uid).toBe('u2')
    expect(un2).not.toHaveBeenCalled()
    stop2()
    expect(un2).toHaveBeenCalledTimes(1)
  })
})

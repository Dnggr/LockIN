import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({ syncTracker: { run: vi.fn(), notifyPending: vi.fn() }, isOnline: vi.fn(() => true) }))
vi.mock('../../src/notes/pagesRepo', () => ({ listenLocalPages: vi.fn(), listenRemoteChanges: vi.fn() }))
// A cursor that lives in this file, so each test sets where the delta listener starts.
const fakeCursor = vi.hoisted(() => ({ ms: 0 }))
vi.mock('../../src/sync/syncCursor', () => ({
  createSyncCursor: () => ({
    get: () => ({ toMillis: () => fakeCursor.ms }),
    advance: vi.fn(),
    clear: () => { fakeCursor.ms = 0 },
  }),
}))

import { listenLocalPages, listenRemoteChanges } from '../../src/notes/pagesRepo'
import { isOnline, syncTracker } from '../../src/sync/index'
import { usePagesStore } from '../../src/notes/pagesStore'
import type { Page } from '../../src/notes/pageModel'

const page = (id: string): Page => ({
  id, title: id, content: '', parentId: null, order: 0, updatedAt: 0, syncedAt: null, deletedAt: null,
})

const local = vi.mocked(listenLocalPages)
const remote = vi.mocked(listenRemoteChanges)

beforeEach(() => {
  vi.clearAllMocks()
  fakeCursor.ms = 0
  vi.mocked(isOnline).mockReturnValue(true)
  local.mockReturnValue(vi.fn())
  remote.mockReturnValue(vi.fn())
})
afterEach(() => vi.useRealTimers())

describe('pagesStore', () => {
  it('loads pages from the local listener and notifies pending writes', () => {
    local.mockImplementation((_ctx, cb) => {
      cb([page('a'), page('b')], true)
      return vi.fn()
    })
    const stop = usePagesStore.getState().start('u1')
    expect(usePagesStore.getState().pages).toHaveLength(2)
    expect(usePagesStore.getState().loaded).toBe(true)
    // once at startup + once for hasPendingWrites
    expect(syncTracker.notifyPending).toHaveBeenCalledTimes(2)
    expect(usePagesStore.getState().ctx().uid).toBe('u1')
    stop()
    expect(usePagesStore.getState().pages).toHaveLength(0)
    expect(usePagesStore.getState().loaded).toBe(false)
    expect(() => usePagesStore.getState().ctx()).toThrow()
  })

  it('notifies pending once at startup even before any snapshot', () => {
    const stop = usePagesStore.getState().start('u1')
    expect(syncTracker.notifyPending).toHaveBeenCalledTimes(1)
    expect(usePagesStore.getState().loaded).toBe(false)
    stop()
  })

  it('cleanup unsubscribes both listeners', () => {
    const unLocal = vi.fn()
    const unRemote = vi.fn()
    local.mockReturnValue(unLocal)
    remote.mockReturnValue(unRemote)
    usePagesStore.getState().start('u1')()
    expect(unLocal).toHaveBeenCalledTimes(1)
    expect(unRemote).toHaveBeenCalledTimes(1)
  })

  it('re-subscribes the remote listener 5000 ms after an error, once', () => {
    vi.useFakeTimers()
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const unRemote1 = vi.fn()
    const unRemote2 = vi.fn()
    remote.mockReturnValueOnce(unRemote1).mockReturnValueOnce(unRemote2)
    const stop = usePagesStore.getState().start('u1')
    const onError = remote.mock.calls[0][2] as (e: Error) => void
    onError(new Error('boom'))
    onError(new Error('boom again')) // a second error while a retry is pending schedules nothing more
    expect(err).toHaveBeenCalled()
    vi.advanceTimersByTime(4999)
    expect(remote).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1)
    expect(remote).toHaveBeenCalledTimes(2)
    expect(unRemote1).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(20_000)
    expect(remote).toHaveBeenCalledTimes(2)
    stop()
    expect(unRemote2).toHaveBeenCalledTimes(1)
    err.mockRestore()
  })

  it('cleanup cancels a pending retry', () => {
    vi.useFakeTimers()
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const stop = usePagesStore.getState().start('u1')
    ;(remote.mock.calls[0][2] as (e: Error) => void)(new Error('boom'))
    stop()
    vi.advanceTimersByTime(10_000)
    expect(remote).toHaveBeenCalledTimes(1)
    err.mockRestore()
  })

  it('start again without cleanup stops the previous session; its stale cleanup leaves the live one alone', () => {
    const unLocal1 = vi.fn()
    const unRemote1 = vi.fn()
    const unLocal2 = vi.fn()
    const unRemote2 = vi.fn()
    local.mockReturnValueOnce(unLocal1).mockReturnValueOnce(unLocal2)
    remote.mockReturnValueOnce(unRemote1).mockReturnValueOnce(unRemote2)
    const stop1 = usePagesStore.getState().start('u1')
    const stop2 = usePagesStore.getState().start('u2')
    expect(unLocal1).toHaveBeenCalledTimes(1)
    expect(unRemote1).toHaveBeenCalledTimes(1)
    stop1()
    expect(usePagesStore.getState().uid).toBe('u2')
    expect(unLocal2).not.toHaveBeenCalled()
    expect(unLocal1).toHaveBeenCalledTimes(1)
    stop2()
    expect(unLocal2).toHaveBeenCalledTimes(1)
    expect(usePagesStore.getState().uid).toBeNull()
  })

  describe('empty cache with an advanced cursor (persistence fell back to memory)', () => {
    /** Starts with a local listener whose callback the test fires by hand. */
    function startWithLocal() {
      let emit: (pages: Page[], pending: boolean) => void = () => {}
      local.mockImplementation((_ctx, cb) => {
        emit = cb
        return vi.fn()
      })
      const stop = usePagesStore.getState().start('u1')
      return { stop, emit: (pages: Page[]) => emit(pages, false) }
    }
    const cursorAtSubscribe: number[] = []
    beforeEach(() => {
      cursorAtSubscribe.length = 0
      remote.mockImplementation((_ctx, cursor) => {
        cursorAtSubscribe.push(cursor.get().toMillis())
        return vi.fn()
      })
    })

    it('clears the cursor and re-subscribes the remote listener from 0, once', () => {
      fakeCursor.ms = 5000
      const unRemote1 = vi.fn()
      remote.mockImplementationOnce((_ctx, cursor) => {
        cursorAtSubscribe.push(cursor.get().toMillis())
        return unRemote1
      })
      const { stop, emit } = startWithLocal()
      emit([])
      expect(unRemote1).toHaveBeenCalledTimes(1)
      expect(cursorAtSubscribe).toEqual([5000, 0])
      fakeCursor.ms = 7000 // advanced by the new listener; a later empty snapshot must not reset it again
      emit([])
      expect(remote).toHaveBeenCalledTimes(2)
      stop()
    })

    it('does nothing when the cursor is at 0', () => {
      const { stop, emit } = startWithLocal()
      emit([])
      expect(remote).toHaveBeenCalledTimes(1)
      stop()
    })

    it('does nothing when the first snapshot has pages, even if a later one is empty', () => {
      fakeCursor.ms = 5000
      const { stop, emit } = startWithLocal()
      emit([page('a')])
      emit([])
      expect(remote).toHaveBeenCalledTimes(1)
      expect(fakeCursor.ms).toBe(5000)
      stop()
    })
  })

  describe('serverSynced', () => {
    it('is false until the first server snapshot of the delta listener', () => {
      const stop = usePagesStore.getState().start('u1')
      expect(usePagesStore.getState().serverSynced).toBe(false)
      const onServer = remote.mock.calls[0][3] as () => void
      onServer()
      expect(usePagesStore.getState().serverSynced).toBe(true)
      stop()
      expect(usePagesStore.getState().serverSynced).toBe(false)
    })

    it('is true when offline and the cache already has pages', () => {
      vi.mocked(isOnline).mockReturnValue(false)
      local.mockImplementation((_ctx, cb) => {
        cb([page('a')], false)
        return vi.fn()
      })
      const stop = usePagesStore.getState().start('u1')
      expect(usePagesStore.getState().serverSynced).toBe(true)
      stop()
    })

    it('stays false when online with cached pages but no server snapshot yet', () => {
      local.mockImplementation((_ctx, cb) => {
        cb([page('a')], false)
        return vi.fn()
      })
      const stop = usePagesStore.getState().start('u1')
      expect(usePagesStore.getState().serverSynced).toBe(false)
      stop()
    })
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({ syncTracker: { run: vi.fn(), notifyPending: vi.fn() }, isOnline: () => true }))
vi.mock('../../src/today/QuickNote', () => ({ addQuickNote: vi.fn(), QUICK_NOTES_TITLE: 'Quick notes' }))
vi.mock('../../src/tasks/addTaskFromText', () => ({ addTaskFromText: vi.fn(() => ({ title: 'Buy milk', landed: 'upcoming', date: '2026-12-17' })) }))

import { handleCapture } from '../../src/layout/captureRequests'
import { usePagesStore } from '../../src/notes/pagesStore'
import { useTasksStore } from '../../src/tasks/tasksStore'
import { addQuickNote } from '../../src/today/QuickNote'
import { addTaskFromText } from '../../src/tasks/addTaskFromText'

const signedIn = (pagesLoaded: boolean, tasksLoaded = true) => {
  usePagesStore.setState({ uid: 'u', loaded: pagesLoaded })
  useTasksStore.setState({ uid: 'u', loaded: tasksLoaded })
}

beforeEach(() => vi.clearAllMocks())
afterEach(() => {
  vi.useRealTimers()
  usePagesStore.setState({ uid: null, loaded: false })
  useTasksStore.setState({ uid: null, loaded: false })
})

describe('handleCapture', () => {
  it('adds a note under Quick notes', async () => {
    signedIn(true)
    expect(await handleCapture('Call the dentist')).toEqual({ ok: true, where: 'note', label: 'Added to Quick notes' })
    expect(addQuickNote).toHaveBeenCalledWith('Call the dentist')
    expect(addTaskFromText).not.toHaveBeenCalled()
  })

  it('treats lowercase "t " as a task, strips the prefix and names the day', async () => {
    signedIn(true)
    const r = await handleCapture('t Buy milk tomorrow')
    expect(addTaskFromText).toHaveBeenCalledWith('Buy milk tomorrow')
    expect(r).toEqual({ ok: true, where: 'task', label: 'Added to Tasks \u00b7 Thu, Dec 17' })
    expect(addQuickNote).not.toHaveBeenCalled()
  })

  it('labels an undated task plainly', async () => {
    signedIn(true)
    vi.mocked(addTaskFromText).mockReturnValueOnce({ title: 'Pay rent', landed: 'nodate', date: null })
    expect(await handleCapture('t Pay rent')).toEqual({ ok: true, where: 'task', label: 'Added to Tasks' })
  })

  it('keeps an uppercase T as a note (P7-21)', async () => {
    signedIn(true)
    expect(await handleCapture('T shirts for the trip')).toEqual({ ok: true, where: 'note', label: 'Added to Quick notes' })
    expect(addTaskFromText).not.toHaveBeenCalled()
  })

  it('keeps a word that only starts with t as a note', async () => {
    signedIn(true)
    await handleCapture('talk to Sam')
    expect(addQuickNote).toHaveBeenCalledWith('talk to Sam')
  })

  it('waits for the pages store before making a note', async () => {
    signedIn(false)
    const p = handleCapture('Idea')
    await Promise.resolve()
    expect(addQuickNote).not.toHaveBeenCalled()
    usePagesStore.setState({ loaded: true })
    expect(await p).toMatchObject({ ok: true, where: 'note' })
    expect(addQuickNote).toHaveBeenCalledTimes(1)
  })

  it('gives up inside the budget when the store never loads', async () => {
    vi.useFakeTimers()
    signedIn(false)
    const p = handleCapture('Idea')
    await vi.advanceTimersByTimeAsync(3600)
    expect(await p).toEqual({ ok: false, message: 'LockIN is not ready. Try again.' })
    expect(addQuickNote).not.toHaveBeenCalled()
  })

  it('waits for the tasks store before making a task', async () => {
    signedIn(true, false)
    const p = handleCapture('t Pay rent')
    await Promise.resolve()
    expect(addTaskFromText).not.toHaveBeenCalled()
    useTasksStore.setState({ loaded: true })
    expect(await p).toMatchObject({ ok: true, where: 'task' })
  })

  it('says to log in when no one is signed in', async () => {
    expect(await handleCapture('Idea')).toEqual({ ok: false, message: 'Log in to LockIN first.' })
    expect(addQuickNote).not.toHaveBeenCalled()
  })
})

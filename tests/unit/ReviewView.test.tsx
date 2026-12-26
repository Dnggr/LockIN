import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({ syncTracker: { run: vi.fn(), notifyPending: vi.fn() }, isOnline: () => true }))
vi.mock('../../src/notes/pagesRepo', () => ({ createPage: vi.fn(() => 'new'), savePage: vi.fn() }))

import { ReviewView } from '../../src/review/ReviewView'
import { usePagesStore } from '../../src/notes/pagesStore'
import { useTasksStore } from '../../src/tasks/tasksStore'
import { useHealthStore } from '../../src/health/healthStore'
import { useMotivationStore } from '../../src/motivation/motivationStore'
import { useFocusStore } from '../../src/focus/focusStore'
import { usePrefsStore } from '../../src/settings/prefsStore'
import { createPage, savePage } from '../../src/notes/pagesRepo'
import { reviewContent } from '../../src/review/reviewNote'
import { weekStats } from '../../src/review/reviewModel'
import type { Page } from '../../src/notes/pageModel'

const show = (path = '/review') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/review/:date?" element={<ReviewView />} />
      </Routes>
    </MemoryRouter>,
  )

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date(2026, 11, 16, 12))
  usePagesStore.setState({ uid: 'u1', loaded: true, pages: [], serverSynced: true })
  useTasksStore.setState({ tasks: [], loaded: true, serverSynced: true })
  useHealthStore.setState({ days: [], loaded: true, serverSynced: true })
  useMotivationStore.setState({ habits: [], loaded: true, serverSynced: true })
  useFocusStore.setState({ sessions: [], loaded: true, serverSynced: true })
  usePrefsStore.setState({ prefs: { parkinsonPct: 75, weekStart: 1, waterGoal: 8 } } as never)
})
afterEach(() => { cleanup(); vi.useRealTimers() })

describe('ReviewView', () => {
  it('shows the week, what to log when it is empty, and pages back', async () => {
    show()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    expect(screen.getByRole('heading', { name: 'Weekly review' })).toBeInTheDocument()
    expect(screen.getByText('Dec 14–Dec 20')).toBeInTheDocument()
    expect(screen.queryByText(/—/)).toBeNull()
    expect(screen.getByRole('link', { name: 'Log sleep, water or mood' })).toHaveAttribute('href', '/health')
    expect(screen.getByRole('link', { name: 'Add one' })).toHaveAttribute('href', '/motivation')
    expect(screen.queryByText(/NaN/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Next week' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Previous week' }))
    expect(screen.getByText('Dec 7–Dec 13')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next week' })).toBeEnabled()
  })

  it('names the tasks done and missed, compares with the week before, and leaves out what was not logged', async () => {
    const t = (id: string, p: object) => ({ id, title: id, notes: '', priority: 0, deadline: null, targetDate: null, estimateMin: null, limitMin: null, actualMin: null, status: 'open', reminderAt: null, repeat: 'none', pageId: null, seriesId: null, completedAt: null, updatedAt: 0, syncedAt: null, deletedAt: null, ...p })
    const at = (day: number, h = 9) => new Date(2026, 11, day, h).getTime()
    useTasksStore.setState({ tasks: [
      t('Late one', { status: 'done', completedAt: at(15, 20) }),
      ...[1, 2, 3, 4, 5].map((n) => t(`Early ${n}`, { status: 'done', completedAt: at(14, n) })),
      t('Skipped', { targetDate: '2026-12-15' }),
      t('Older', { status: 'done', completedAt: at(8) }),
    ] as never })
    useHealthStore.setState({ days: [{ date: '2026-12-15', water: 0, sleepStart: null, sleepEnd: null, exercise: [], mood: 4, moodNote: '', updatedAt: 0 }] as never })
    show()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    expect(screen.getByText('Last week: 1')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Skipped' })).toHaveAttribute('href', '/tasks/Skipped')
    expect(screen.getByRole('link', { name: 'Early 1' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Late one' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Show all 6' }))
    expect(screen.getByRole('link', { name: 'Late one' })).toBeInTheDocument()
    expect(screen.getByText('Average mood: 4.0 (Good)')).toBeInTheDocument()
    expect(screen.queryByText(/Average sleep|Water:/)).toBeNull()
  })

  it('says nothing about empty sections until the server has answered', () => {
    useHealthStore.setState({ serverSynced: false })
    show()
    expect(screen.queryByText('Nothing logged.')).toBeNull()
  })

  it('Save as note confirms and links to the note', async () => {
    show()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await user.type(screen.getByLabelText('What went well?'), 'Lots')
    await user.click(screen.getByRole('button', { name: 'Save as note' }))
    expect(screen.getByText('Saved to Weekly reviews')).toBeInTheDocument()
    expect(savePage).toHaveBeenCalled()
    expect(screen.getByRole('link', { name: /Weekly review — Dec 14–Dec 20/ })).toHaveAttribute('href', '/page/new')
  })

  it('keeps an unsaved draft per week across leaving the page, and drops it once saved', async () => {
    const first = show()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await user.type(screen.getByLabelText('What went well?'), 'Kept my streak')
    first.unmount() // the user went to Tasks
    show()
    expect(screen.getByLabelText('What went well?')).toHaveValue('Kept my streak')
    // Another week has its own (empty) draft.
    await user.click(screen.getByRole('button', { name: 'Previous week' }))
    expect(screen.getByLabelText('What went well?')).toHaveValue('')
    await user.click(screen.getByRole('button', { name: 'Next week' }))
    expect(screen.getByLabelText('What went well?')).toHaveValue('Kept my streak')
    await user.click(screen.getByRole('button', { name: 'Save as note' }))
    cleanup()
    show()
    expect(screen.getByLabelText('What went well?')).toHaveValue('') // saved: no draft; the empty store has no note here
  })

  it('a draft belongs to one account', async () => {
    const first = show()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await user.type(screen.getByLabelText('What went well?'), 'Mine')
    first.unmount()
    usePagesStore.setState({ uid: 'u2' })
    show()
    expect(screen.getByLabelText('What went well?')).toHaveValue('')
  })

  it('changing the week clears the answers and Save targets that week', async () => {
    show()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await user.type(screen.getByLabelText('What went well?'), 'Lots')
    await user.click(screen.getByRole('button', { name: 'Previous week' }))
    expect(screen.getByLabelText('What went well?')).toHaveValue('')
    await user.click(screen.getByRole('button', { name: 'Save as note' }))
    expect(screen.getByRole('link', { name: /Weekly review — Dec 7–Dec 13/ })).toBeInTheDocument()
  })

  const existing = () => [
    { id: 'r', title: 'Weekly reviews', content: '', parentId: null, order: 1000, updatedAt: 0, syncedAt: null, deletedAt: null },
    { id: 'w', title: 'Weekly review — Dec 14–Dec 20', content: '', parentId: 'r', order: 1000, updatedAt: 0, syncedAt: null, deletedAt: null },
  ]

  it('an existing week note asks before replacing; Cancel writes nothing', async () => {
    usePagesStore.setState({ pages: existing() })
    show()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await user.click(screen.getByRole('button', { name: 'Save as note' }))
    expect(screen.getByText('Replace the saved review for this week?')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByText('Replace the saved review for this week?')).toBeNull()
    expect(savePage).not.toHaveBeenCalled()
    expect(createPage).not.toHaveBeenCalled()
  })

  it('Replace overwrites the existing week note', async () => {
    usePagesStore.setState({ pages: existing() })
    show()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await user.click(screen.getByRole('button', { name: 'Save as note' }))
    await user.click(screen.getByRole('button', { name: 'Replace' }))
    expect(savePage).toHaveBeenCalledTimes(1)
    expect(vi.mocked(savePage).mock.calls[0][1]).toBe('w')
  })

  it('no existing note saves without a confirm', async () => {
    show()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await user.click(screen.getByRole('button', { name: 'Save as note' }))
    expect(screen.queryByText('Replace the saved review for this week?')).toBeNull()
    expect(savePage).toHaveBeenCalled()
  })

  it('a malformed or impossible date falls back to today', () => {
    show('/review/garbage')
    expect(screen.getByText('Dec 14–Dec 20')).toBeInTheDocument()
    cleanup()
    show('/review/2026-02-31')
    expect(screen.getByText('Dec 14–Dec 20')).toBeInTheDocument()
  })

  it('Save as note is disabled until pages are loaded', () => {
    usePagesStore.setState({ loaded: false })
    show()
    expect(screen.getByRole('button', { name: 'Save as note' })).toBeDisabled()
  })

  describe('saved note', () => {
    const stats = weekStats({ date: '2026-12-16', today: '2026-12-16', weekStart: 1, waterGoal: 8, tasks: [], sessions: [], health: [], habits: [] })
    const pg = (id: string, p: Partial<Page>): Page => ({ id, title: id, content: '', parentId: null, order: 1000, updatedAt: 0, syncedAt: null, deletedAt: null, ...p })
    const pages = (): Page[] => [
      pg('root', { title: 'Weekly reviews' }),
      pg('n1', { title: 'Weekly review — Dec 14–Dec 20', parentId: 'root', content: reviewContent(stats, { well: 'Shipped', notWell: 'Late', focus: 'Exams' }) }),
    ]

    it('prefills the answers and links to the saved note', () => {
      usePagesStore.setState({ pages: pages() })
      show()
      expect(screen.getByLabelText('What went well?')).toHaveValue('Shipped')
      expect(screen.getByLabelText("What didn't?")).toHaveValue('Late')
      expect(screen.getByLabelText('What is the focus next week?')).toHaveValue('Exams')
      expect(screen.getByText('Saved review for this week')).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Open note' })).toHaveAttribute('href', '/page/n1')
    })

    it('says when a stale draft shadows the saved review, and Discard brings the review back (A-1)', async () => {
      usePagesStore.setState({ pages: pages() })
      localStorage.setItem('lockin.review.draft.u1.2026-12-14', JSON.stringify({ well: 'Old draft', notWell: '', focus: '' }))
      show()
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      expect(screen.getByLabelText('What went well?')).toHaveValue('Old draft')
      expect(screen.getByText(/unsaved draft/i)).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Discard draft' }))
      expect(screen.getByLabelText('What went well?')).toHaveValue('Shipped')
      expect(screen.queryByText(/unsaved draft/i)).toBeNull()
      expect(localStorage.getItem('lockin.review.draft.u1.2026-12-14')).toBeNull()
    })

    it('shows no saved line without a note', () => {
      show()
      expect(screen.queryByText('Saved review for this week')).toBeNull()
    })

    it('a note arriving late fills untouched answers', async () => {
      usePagesStore.setState({ loaded: false, pages: [] })
      show()
      await act(async () => { usePagesStore.setState({ loaded: true, pages: pages() }) })
      expect(screen.getByLabelText('What went well?')).toHaveValue('Shipped')
    })

    it('a note arriving late does not overwrite typed text', async () => {
      usePagesStore.setState({ loaded: false, pages: [] })
      show()
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
      await user.type(screen.getByLabelText('What went well?'), 'Mine')
      await act(async () => { usePagesStore.setState({ loaded: true, pages: pages() }) })
      expect(screen.getByLabelText('What went well?')).toHaveValue('Mine')
      expect(screen.getByLabelText("What didn't?")).toHaveValue('')
    })
  })
})

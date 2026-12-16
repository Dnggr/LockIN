import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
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

const show = (path = '/review') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/review/:date?" element={<ReviewView />} />
      </Routes>
    </MemoryRouter>,
  )

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date(2026, 11, 16, 12))
  usePagesStore.setState({ uid: 'u1', loaded: true, pages: [], serverSynced: true })
  useTasksStore.setState({ tasks: [], loaded: true })
  useHealthStore.setState({ days: [], loaded: true })
  useMotivationStore.setState({ habits: [], loaded: true })
  useFocusStore.setState({ sessions: [], loaded: true })
  usePrefsStore.setState({ prefs: { parkinsonPct: 75, weekStart: 1, waterGoal: 8 } } as never)
})
afterEach(() => { cleanup(); vi.useRealTimers() })

describe('ReviewView', () => {
  it('shows the week, dashes for empty stats, and pages back', async () => {
    show()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    expect(screen.getByRole('heading', { name: 'Weekly review' })).toBeInTheDocument()
    expect(screen.getByText('Dec 14–Dec 20')).toBeInTheDocument()
    expect(screen.getAllByText('—').length).toBeGreaterThan(0)
    expect(screen.queryByText(/NaN/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Next week' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Previous week' }))
    expect(screen.getByText('Dec 7–Dec 13')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next week' })).toBeEnabled()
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
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'

vi.mock('../../src/firebase/app', () => ({ db: {}, auth: {} }))
vi.mock('../../src/sync/index', () => {
  const synced = { kind: 'synced' }
  return {
    syncTracker: { run: vi.fn(), notifyPending: vi.fn(), getStatus: () => synced, subscribe: () => () => {}, retry: vi.fn() },
    isOnline: () => true,
  }
})
vi.mock('../../src/notes/pagesRepo', () => ({
  createPage: vi.fn(() => 'new-id'),
  savePage: vi.fn(),
  trashPage: vi.fn(),
  restorePage: vi.fn(),
  listenLocalPages: vi.fn(),
  listenRemoteChanges: vi.fn(),
}))
vi.mock('../../src/tasks/tasksRepo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/tasks/tasksRepo')>()),
  restoreTask: vi.fn(),
}))
vi.mock('../../src/settings/prefsRepo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/settings/prefsRepo')>()),
  setPrefsDoc: vi.fn(),
}))

import { AppShell } from '../../src/layout/AppShell'
import { usePagesStore } from '../../src/notes/pagesStore'
import type { Page } from '../../src/notes/pageModel'
import { useTasksStore } from '../../src/tasks/tasksStore'
import { usePrefsStore } from '../../src/settings/prefsStore'
import { restoreTask } from '../../src/tasks/tasksRepo'
import { setPrefsDoc } from '../../src/settings/prefsRepo'
import type { Task } from '../../src/tasks/taskModel'

const page = (id: string, patch: Partial<Page> = {}): Page => ({
  id, title: id, content: '', parentId: null, order: 0, updatedAt: 0, syncedAt: null, deletedAt: null, ...patch,
})
const firstPage = () => screen.queryByRole('button', { name: 'Create your first page' })
const task = (id: string, patch: Partial<Task> = {}): Task => ({
  id, title: id, notes: '', priority: 0, deadline: null, targetDate: null, estimateMin: null, limitMin: null,
  actualMin: null, status: 'open', reminderAt: null, repeat: 'none', pageId: null, seriesId: null,
  completedAt: null, updatedAt: 0, syncedAt: null, deletedAt: null, ...patch,
})
const show = (path = '/') => render(<MemoryRouter initialEntries={[path]}><AppShell /></MemoryRouter>)

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date(2026, 11, 16, 12, 0, 0))
  usePagesStore.setState({ uid: 'u1', loaded: true, pages: [], serverSynced: false })
  useTasksStore.setState({ uid: 'u1', loaded: true, tasks: [], serverSynced: true })
  usePrefsStore.setState({ uid: 'u1', prefs: { parkinsonPct: 75, weekStart: 1, waterGoal: 8 } })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('AppShell scroll', () => {
  it('resets the main pane scroll on a path change', async () => {
    const { container } = show('/today')
    const main = container.querySelector('main') as HTMLElement
    main.scrollTop = 300
    await userEvent.click(screen.getAllByRole('link', { name: 'Focus' })[0])
    expect(main.scrollTop).toBe(0)
  })
})

describe('AppShell notes home', () => {
  it('shows no empty state before the first server snapshot', () => {
    show('/notes')
    expect(firstPage()).toBeNull()
    expect(screen.queryByText('Pick a page from the sidebar.')).toBeNull()
  })

  it('shows the empty state once the server confirmed there are no pages', () => {
    usePagesStore.setState({ serverSynced: true })
    show('/notes')
    expect(firstPage()).toBeInTheDocument()
  })

  it('cached pages are shown without waiting for the server', () => {
    usePagesStore.setState({ pages: [page('a')] })
    show('/notes')
    expect(firstPage()).toBeNull()
    expect(screen.getByText('Pick a page from the sidebar.')).toBeInTheDocument()
  })
})

describe('AppShell navigation', () => {
  it('/ lands on Today', () => {
    show('/')
    expect(screen.getByRole('heading', { level: 1, name: 'Wednesday, Dec 16' })).toBeInTheDocument()
    expect(screen.getByLabelText('Quick note')).toBeInTheDocument()
  })

  it('the sidebar reads Today, the notes tree, Tasks, Calendar, Focus, Health, Motivation, Weekly review, Templates, Trash, Settings', () => {
    usePagesStore.setState({ pages: [page('Work')] })
    show()
    const links = within(screen.getByRole('complementary', { name: 'Sidebar' })).getAllByRole('link').map((a) => a.textContent)
    expect(links).toEqual(['Today', 'Work', 'Tasks', 'Calendar', 'Focus', 'Health', 'Motivation', 'Weekly review', 'Templates', 'Trash', 'Settings'])
  })

  it('the phone More screen lists Focus, Health, Motivation, Weekly review, Templates, Trash and Settings', () => {
    show('/more')
    const links = within(screen.getByRole('main')).getAllByRole('link').map((a) => a.textContent)
    expect(links).toEqual(['Focus', 'Health', 'Motivation', 'Weekly review', 'Templates', 'Trash', 'Settings'])
  })

  it('the phone More screen links to Focus, and /focus offers a Pomodoro', () => {
    show('/more')
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Focus' })).toHaveAttribute('href', '/focus')
    cleanup()
    show('/focus')
    expect(screen.getByRole('heading', { name: 'Focus' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Start Pomodoro' })).toBeEnabled()
  })

  it('the bottom bar is Today, Notes, Tasks, Calendar, More', () => {
    show()
    const bar = within(screen.getByRole('navigation', { name: 'Bottom bar' }))
    expect(bar.getAllByRole('link').map((a) => a.textContent)).toEqual(['Today', 'Notes', 'Tasks', 'Calendar', 'More'])
    expect(bar.getByRole('link', { name: 'Today' })).toHaveAttribute('href', '/today')
    expect(bar.getByRole('link', { name: 'Notes' })).toHaveAttribute('href', '/notes')
  })

  it('/tasks shows the Tasks screen and /calendar a placeholder', () => {
    show('/tasks')
    expect(screen.getByRole('heading', { name: 'Tasks' })).toBeInTheDocument()
    cleanup()
    show('/calendar')
    expect(screen.getByRole('heading', { name: 'Calendar' })).toBeInTheDocument()
  })

  it('/tasks/:id opens the editor beside the list', () => {
    useTasksStore.setState({ tasks: [task('t1', { title: 'Write' })] })
    show('/tasks/t1')
    expect(screen.getByRole('complementary', { name: 'Task editor' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Tasks' })).toBeInTheDocument()
  })
})

describe('Trash', () => {
  it('says how long items are kept and that it is empty', () => {
    show('/trash')
    expect(screen.getByText('Items stay in Trash until you restore them. Automatic clean-up after 30 days comes in a later update.')).toBeInTheDocument()
    expect(screen.getByText('Trash is empty.')).toBeInTheDocument()
  })

  it('lists trashed tasks with their deleted date and restores one', async () => {
    const deletedAt = new Date(2026, 11, 3, 10).getTime()
    useTasksStore.setState({ tasks: [task('Live'), task('Gone task', { deletedAt })] })
    show('/trash')
    expect(screen.queryByText('Trash is empty.')).toBeNull()
    const section = screen.getByRole('region', { name: 'Tasks' })
    const row = within(section).getByRole('listitem')
    expect(row).toHaveTextContent('Gone task')
    expect(row).toHaveTextContent(`Deleted ${new Date(deletedAt).toLocaleDateString()}`)
    expect(within(section).queryByText('Live')).toBeNull()
    await userEvent.click(within(row).getByRole('button', { name: 'Restore' }))
    expect(restoreTask).toHaveBeenCalledTimes(1)
    expect(vi.mocked(restoreTask).mock.calls[0][1]).toBe('Gone task')
  })
})

describe('Settings prefs', () => {
  it('Time limit and Week starts on write numbers to prefs', async () => {
    show('/settings')
    expect(screen.getByLabelText('Time limit')).toHaveValue('75')
    expect(screen.getByLabelText('Week starts on')).toHaveValue('1')
    await userEvent.selectOptions(screen.getByLabelText('Time limit'), '50% of estimate')
    expect(vi.mocked(setPrefsDoc).mock.calls[0][1]).toEqual({ parkinsonPct: 50 })
    await userEvent.selectOptions(screen.getByLabelText('Week starts on'), 'Sunday')
    expect(vi.mocked(setPrefsDoc).mock.calls[1][1]).toEqual({ weekStart: 0 })
  })
})

describe('AppShell search', () => {
  it('Ctrl+K opens the search dialog, and the sidebar has a Search button with its shortcut', async () => {
    const user = userEvent.setup()
    show('/today')
    const sidebar = within(screen.getByLabelText('Sidebar'))
    expect(sidebar.getByRole('button', { name: /^Search/ }).textContent).toContain('Ctrl+K')
    expect(screen.queryByRole('dialog', { name: 'Search' })).toBeNull()
    await user.keyboard('{Control>}k{/Control}')
    expect(screen.getByRole('dialog', { name: 'Search' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Search' })).toBeNull()
    await user.click(sidebar.getByRole('button', { name: /^Search/ }))
    expect(screen.getByRole('dialog', { name: 'Search' })).toBeInTheDocument()
  })

  it('Ctrl+K also matches by physical key', async () => {
    show('/today')
    fireEvent.keyDown(window, { key: 'ˆ', code: 'KeyK', metaKey: true })
    expect(screen.getByRole('dialog', { name: 'Search' })).toBeInTheDocument()
  })
})

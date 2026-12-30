import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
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
import { preloadScreens } from '../../src/layout/screens'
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

// As in the app moments after its start: every screen is loaded.
beforeAll(preloadScreens)
beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date(2026, 11, 16, 12, 0, 0))
  usePagesStore.setState({ uid: 'u1', loaded: true, pages: [], serverSynced: false })
  useTasksStore.setState({ uid: 'u1', loaded: true, tasks: [], serverSynced: true })
  usePrefsStore.setState({ uid: 'u1', prefs: { parkinsonPct: 75, weekStart: 1, waterGoal: 8, journalTemplate: 'blank' } })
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

describe('AppShell skip link', () => {
  it('is the first tab stop and moves focus to the page content', async () => {
    const { container } = show('/today')
    await userEvent.tab()
    const skip = screen.getByRole('link', { name: 'Skip to content' })
    expect(skip).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(container.querySelector('main')).toHaveFocus()
  })
})

describe('AppShell notes home', () => {
  it('shows no empty state before the first server snapshot', () => {
    show('/notes')
    expect(firstPage()).toBeNull()
    expect(screen.queryByText('Pick a page from the list.')).toBeNull()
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
    expect(screen.getByText('Pick a page from the list.')).toBeInTheDocument()
  })
})

describe('AppShell navigation', () => {
  it('/ lands on Today', () => {
    show('/')
    expect(screen.getByRole('heading', { level: 1, name: 'Wednesday, Dec 16' })).toBeInTheDocument()
    expect(screen.getByLabelText('Quick note')).toBeInTheDocument()
  })

  it('the strip reads Today, Notes, Journal, Tasks and the rest, then the notes tree', () => {
    usePagesStore.setState({ pages: [page('Work')] })
    show('/notes')
    const links = within(screen.getByRole('complementary', { name: 'Sidebar' })).getAllByRole('link').map((a) => a.textContent)
    expect(links).toEqual(['Today', 'Notes', 'Journal', 'Tasks', 'Calendar', 'Focus', 'Health', 'Motivation', 'Weekly review', 'Stats', 'Templates', 'Trash', 'Settings', 'Work'])
  })

  it('the notes list is there for notes only, and can be hidden', async () => {
    usePagesStore.setState({ pages: [page('Work'), page('Sub', { parentId: 'Work' })] })
    show('/today')
    const bar = within(screen.getByRole('complementary', { name: 'Sidebar' }))
    expect(bar.queryByRole('link', { name: 'Work' })).toBeNull()
    expect(bar.queryByRole('button', { name: /notes list/ })).toBeNull()
    await userEvent.click(bar.getByRole('link', { name: 'Notes' }))
    expect(bar.getByRole('link', { name: 'Notes' })).toHaveAttribute('aria-current', 'page')
    await userEvent.click(bar.getByRole('button', { name: /collapse/i }))
    await userEvent.click(bar.getByRole('link', { name: 'Work' }))
    await userEvent.click(bar.getByRole('button', { name: 'Hide notes list' }))
    expect(bar.queryByRole('link', { name: 'Work' })).toBeNull()
    expect(localStorage.getItem('lockin.notesPanel')).toBe('hidden')
    // By shortcut: the page would be empty without its list. The folded branch is still folded.
    await userEvent.keyboard('gn')
    expect(bar.getByRole('link', { name: 'Work' })).toBeInTheDocument()
    expect(bar.queryByRole('link', { name: 'Sub' })).toBeNull()
    await userEvent.click(bar.getByRole('link', { name: 'Work' }))
    expect(bar.queryByRole('link', { name: 'Work' })).toBeNull()
    await userEvent.click(bar.getByRole('button', { name: 'Show notes list' }))
    expect(bar.getByRole('link', { name: 'Work' })).toBeInTheDocument()
  })

  it('the phone More screen lists Focus, Health, Motivation, Weekly review, Stats, Templates, Trash and Settings', () => {
    show('/more')
    const links = within(screen.getByRole('main')).getAllByRole('link').map((a) => a.textContent)
    expect(links).toEqual(['Journal', 'Focus', 'Health', 'Motivation', 'Weekly review', 'Stats', 'Templates', 'Trash', 'Settings'])
  })

  it('marks Journal active on a note under the live Journal root, in the sidebar', () => {
    usePagesStore.setState({ pages: [page('jr', { title: 'Journal' }), page('jn', { parentId: 'jr' }), page('other')] })
    show('/page/jn')
    expect(screen.getByLabelText('Sidebar').querySelector('a[href="/journal"]')!.getAttribute('aria-current')).toBe('page')
    cleanup()
    usePagesStore.setState({ pages: [page('jr', { title: 'Journal' }), page('other')] })
    show('/page/other')
    expect(screen.getByLabelText('Sidebar').querySelector('a[href="/journal"]')!.getAttribute('aria-current')).toBeNull()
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
    expect(screen.getByText('Items in Trash are deleted forever after 30 days.')).toBeInTheDocument()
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
  it('Ctrl+K opens the search dialog, and the strip has a Search button with its shortcut', async () => {
    const user = userEvent.setup()
    show('/today')
    const sidebar = within(screen.getByLabelText('Sidebar'))
    expect(sidebar.getByRole('button', { name: 'Search' }).title).toContain('Ctrl+K')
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

describe('AppShell shortcuts', () => {
  it('? opens the shortcuts sheet, Esc closes it', async () => {
    show('/today')
    await userEvent.keyboard('?')
    const sheet = screen.getByRole('dialog', { name: 'Keyboard shortcuts' })
    expect(within(sheet).getByText('Go to Today')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('g then k goes to Tasks; typing in an input does not trigger shortcuts', async () => {
    show('/today')
    await userEvent.keyboard('gk')
    expect(await screen.findByLabelText('Add a task')).toBeInTheDocument()
    await userEvent.click(screen.getByLabelText('Add a task'))
    await userEvent.keyboard('?gt')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByLabelText('Add a task')).toHaveValue('?gt')
  })

  it('n makes a new note; Ctrl+K opens the palette and a single key then types, not triggers', async () => {
    show('/today')
    await userEvent.keyboard('n')
    const { createPage } = await import('../../src/notes/pagesRepo')
    expect(createPage).toHaveBeenCalledTimes(1)
    await userEvent.keyboard('{Control>}k{/Control}')
    expect(screen.getByRole('dialog', { name: 'Search' })).toBeInTheDocument()
    await userEvent.keyboard('?')
    expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).toBeNull()
    expect(screen.getByPlaceholderText('Search notes or type a command')).toHaveValue('?')
  })

  it('New task from the palette focuses Add a task and leaves no flag behind', async () => {
    show('/today')
    await userEvent.keyboard('{Control>}k{/Control}')
    await userEvent.type(screen.getByPlaceholderText('Search notes or type a command'), 'new task{Enter}')
    const box = await screen.findByLabelText('Add a task')
    expect(box).toHaveFocus()
  })

  it('New task from /tasks/:id goes to the list and focuses the box', async () => {
    useTasksStore.setState({ tasks: [task('t1')] })
    show('/tasks/t1')
    await userEvent.keyboard('{Control>}k{/Control}')
    await userEvent.type(screen.getByPlaceholderText('Search notes or type a command'), 'new task{Enter}')
    expect(await screen.findByLabelText('Add a task')).toHaveFocus()
    expect(screen.queryByLabelText('Title')).toBeNull()
  })

  it('closing the shortcuts sheet opened from the palette returns focus to the opener', async () => {
    show('/today')
    const opener = screen.getByLabelText('Quick note')
    opener.focus()
    await userEvent.keyboard('{Control>}k{/Control}')
    await userEvent.type(screen.getByPlaceholderText('Search notes or type a command'), 'show keyboard{Enter}')
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(opener).toHaveFocus()
  })
})

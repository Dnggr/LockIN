import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({
  syncTracker: { run: vi.fn(), notifyPending: vi.fn() },
  isOnline: vi.fn(() => true),
}))
vi.mock('../../src/tasks/tasksRepo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/tasks/tasksRepo')>()),
  createTask: vi.fn(() => 'new-task'),
  updateTask: vi.fn(),
  patchSubtask: vi.fn(),
  setTaskDone: vi.fn(),
  trashTask: vi.fn(),
  trashUndoneNext: vi.fn(),
  restoreTask: vi.fn(),
}))
vi.mock('../../src/notes/pagesRepo', () => ({
  listenLocalPages: vi.fn(),
  listenRemoteChanges: vi.fn(),
}))

import { dismissToast, useToastStore } from '../../src/ui/toast'
import { isOnline } from '../../src/sync/index'
import { createTask, setTaskDone, trashUndoneNext, patchSubtask, updateTask } from '../../src/tasks/tasksRepo'
import { useTasksStore } from '../../src/tasks/tasksStore'
import { usePagesStore } from '../../src/notes/pagesStore'
import { TasksView } from '../../src/tasks/TasksView'
import { useToday } from '../../src/tasks/useToday'
import { addDays, todayStr } from '../../src/tasks/dates'
import { nextOccurrence, type Task } from '../../src/tasks/taskModel'
import { toggleDone } from '../../src/tasks/TaskRow'
import type { Page } from '../../src/notes/pageModel'

const today = todayStr()
const task = (id: string, patch: Partial<Task> = {}): Task => ({
  id, title: id, notes: '', priority: 0, deadline: null, targetDate: null, estimateMin: null, limitMin: null,
  actualMin: null, status: 'open', reminderAt: null, repeat: 'none', pageId: null, seriesId: null,
  completedAt: null, updatedAt: 0, syncedAt: null, deletedAt: null, ...patch,
})
const page = (id: string, patch: Partial<Page> = {}): Page => ({
  id, title: id, content: '', parentId: null, order: 0, updatedAt: 0, syncedAt: null, deletedAt: null, ...patch,
})

const fixture: Task[] = [
  task('Late', { deadline: addDays(today, -2), estimateMin: 60, limitMin: 45, priority: 3 }),
  task('Now', { targetDate: today, deadline: addDays(today, 4), estimateMin: 25, limitMin: 19 }),
  task('Later', { deadline: addDays(today, 3), estimateMin: 15, limitMin: 11 }),
  task('Someday'),
  task('Finished', { status: 'done', completedAt: 5 }),
  task('Binned', { deletedAt: 9 }),
]

function Where() {
  const l = useLocation()
  return <div data-testid="where">{l.pathname + l.search}</div>
}

function show(path = '/tasks') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/tasks/:id?" element={<TasksView />} />
        <Route path="*" element={null} />
      </Routes>
      <Where />
    </MemoryRouter>,
  )
}

const tab = (name: RegExp) => screen.getByRole('tab', { name })
const titles = () => screen.queryAllByRole('link', { name: /^(Late|Now|Later|Someday|Finished|Binned)$/ }).map((a) => a.textContent)

beforeEach(() => {
  dismissToast()
  vi.clearAllMocks()
  vi.mocked(isOnline).mockReturnValue(true)
  useTasksStore.setState({ uid: 'u1', loaded: true, serverSynced: true, tasks: fixture })
  usePagesStore.setState({ uid: 'u1', loaded: true, serverSynced: true, pages: [] })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('TasksView tabs', () => {
  it('does not wrap on a phone', () => {
    render(<MemoryRouter initialEntries={['/tasks']}><Routes><Route path="/tasks/:id?" element={<TasksView />} /></Routes></MemoryRouter>)
    expect(screen.getByRole('tablist')).toHaveClass('overflow-x-auto', 'overflow-y-hidden', 'no-scrollbar')
    for (const t of screen.getAllByRole('tab')) expect(t).toHaveClass('whitespace-nowrap')
  })

  it('buckets tasks into Today, Upcoming, No date and Done with counts', async () => {
    show()
    expect(tab(/^Today 2$/)).toHaveAttribute('aria-selected', 'true')
    expect(tab(/^Upcoming 1$/)).toBeInTheDocument()
    expect(tab(/^No date 1$/)).toBeInTheDocument()
    expect(tab(/^Done 1$/)).toBeInTheDocument()
    expect(titles()).toEqual(['Late', 'Now'])

    await userEvent.click(tab(/^Upcoming/))
    expect(titles()).toEqual(['Later'])
    expect(screen.getByTestId('where')).toHaveTextContent('/tasks?tab=upcoming')
    await userEvent.click(tab(/^No date/))
    expect(titles()).toEqual(['Someday'])
    await userEvent.click(tab(/^Done/))
    expect(titles()).toEqual(['Finished'])
  })

  it('reads the tab from the URL and falls back to Today for an unknown one', () => {
    show('/tasks?tab=nodate')
    expect(titles()).toEqual(['Someday'])
    cleanup()
    show('/tasks?tab=bogus')
    expect(titles()).toEqual(['Late', 'Now'])
  })

  it('a row shows Overdue, the estimate → limit chip and the priority', () => {
    show()
    const late = screen.getByRole('listitem', { name: 'Late' })
    expect(within(late).getByText(/^Overdue · /)).toHaveClass('text-red-600')
    expect(within(late).getByText('60 → 45 min')).toBeInTheDocument()
    expect(within(late).getByLabelText('Priority: High')).toBeInTheDocument()
    // The heading above says Today.
    expect(within(screen.getByRole('listitem', { name: 'Now' })).queryByText('Today')).toBeNull()
  })

  it('ticking a row calls setTaskDone with every known id, trashed included', async () => {
    show()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Done: Now' }))
    expect(setTaskDone).toHaveBeenCalledTimes(1)
    const [, t, done, ids] = vi.mocked(setTaskDone).mock.calls[0]
    expect(t.id).toBe('Now')
    expect(done).toBe(true)
    expect([...ids].sort()).toEqual(fixture.map((f) => f.id).sort())
  })

  it('ticking offers "Task done" with Undo, which reopens the task (Q-6)', async () => {
    show()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Done: Now' }))
    expect(useToastStore.getState().message).toBe('Task done')
    act(() => useToastStore.getState().action!.run())
    const [, t, done] = vi.mocked(setTaskDone).mock.calls[1]
    expect([t.id, done]).toEqual(['Now', false])
  })

  it('tick, Undo, tick on a repeating task leaves exactly one live next occurrence (round 2)', () => {
    const rep = task('Standup', { deadline: today, estimateMin: 25, limitMin: 19, repeat: 'weekly' })
    const nextId = nextOccurrence(rep, todayStr())!.id
    act(() => useTasksStore.setState({ tasks: [rep] }))
    toggleDone(rep, true)
    expect(setTaskDone).toHaveBeenLastCalledWith(expect.anything(), rep, true, new Set(['Standup']))
    // The write made the next occurrence; Undo trashes it.
    act(() => useTasksStore.setState({ tasks: [rep, task(nextId, { deadline: addDays(today, 7), repeat: 'weekly' })] }))
    act(() => useToastStore.getState().action!.run())
    expect(trashUndoneNext).toHaveBeenCalledWith(expect.anything(), nextId)
    // A fresh session: nothing in memory but what the docs say (the marker is in the doc).
    act(() => useTasksStore.setState({ tasks: [rep, task(nextId, { deadline: addDays(today, 7), repeat: 'weekly', deletedAt: 5, undoTrashed: true })] }))
    // Ticking again must write the next occurrence again: the trashed one does not count as existing.
    toggleDone(rep, true)
    const ids = vi.mocked(setTaskDone).mock.calls.at(-1)![3] as ReadonlySet<string>
    expect(ids.has(nextId)).toBe(false)
    expect(ids.has('Standup')).toBe(true)
  })

  it('a next occurrence the user trashed on purpose still blocks a new one', () => {
    const rep = task('Standup', { deadline: today, estimateMin: 25, limitMin: 19, repeat: 'weekly' })
    const nextId = nextOccurrence(rep, todayStr())!.id
    act(() => useTasksStore.setState({ tasks: [rep, task(nextId, { deletedAt: 5 })] }))
    toggleDone(rep, true)
    expect((vi.mocked(setTaskDone).mock.calls.at(-1)![3] as ReadonlySet<string>).has(nextId)).toBe(true)
  })

  it('unticking a done task reopens it', async () => {
    show('/tasks?tab=done')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Done: Finished' }))
    expect(vi.mocked(setTaskDone).mock.calls[0][2]).toBe(false)
  })

  it('a row link opens the editor keeping the tab, and Close returns to that tab', async () => {
    show('/tasks?tab=upcoming')
    await userEvent.click(screen.getByRole('link', { name: 'Later' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/tasks/Later?tab=upcoming')
    expect(screen.getByRole('complementary', { name: 'Task editor' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/tasks\?tab=upcoming$/)
  })

  it('an unknown task id shows "Task not found" with Close once synced, and does not redirect', async () => {
    show('/tasks/nope?tab=upcoming')
    expect(screen.queryByRole('complementary', { name: 'Task editor' })).toBeNull()
    const pane = screen.getByRole('complementary', { name: 'Missing task' })
    expect(pane).toHaveTextContent('Task not found')
    expect(screen.getByTestId('where')).toHaveTextContent('/tasks/nope')
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/tasks\?tab=upcoming$/)
  })

  it('a trashed task id is not found either', () => {
    show('/tasks/Binned')
    expect(screen.getByText('Task not found')).toBeInTheDocument()
  })

  it('before the first server answer an unknown id shows only Close', async () => {
    useTasksStore.setState({ serverSynced: false })
    show('/tasks/nope')
    expect(screen.queryByText('Task not found')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/tasks\?tab=today$/)
  })

  it('offline before the cache has loaded, an unknown id is not declared missing', () => {
    useTasksStore.setState({ serverSynced: false, loaded: false, tasks: [] })
    vi.mocked(isOnline).mockReturnValue(false)
    show('/tasks/nope')
    expect(screen.queryByText('Task not found')).toBeNull()
  })

  it('offline with a cache an unknown id says "Task not found" without waiting', () => {
    useTasksStore.setState({ serverSynced: false })
    vi.mocked(isOnline).mockReturnValue(false)
    show('/tasks/nope')
    expect(screen.getByText('Task not found')).toBeInTheDocument()
  })
})

describe('TasksView open note', () => {
  it('links a live page, says when it is in Trash, and shows nothing when the page is unknown', () => {
    useTasksStore.setState({
      tasks: [task('A', { pageId: 'p1' }), task('B', { pageId: 'p2' }), task('C', { pageId: 'p3' })],
    })
    usePagesStore.setState({ pages: [page('p1'), page('p2', { deletedAt: 3 })] })
    show('/tasks?tab=nodate')
    const a = screen.getByRole('listitem', { name: 'A' })
    expect(within(a).getByRole('link', { name: 'Open note' })).toHaveAttribute('href', '/page/p1')
    expect(within(screen.getByRole('listitem', { name: 'B' })).getByText('Note is in Trash')).toBeInTheDocument()
    expect(within(screen.getByRole('listitem', { name: 'B' })).queryByRole('link', { name: 'Open note' })).toBeNull()
    const c = screen.getByRole('listitem', { name: 'C' })
    expect(within(c).queryByText('Open note')).toBeNull()
    expect(within(c).queryByText('Note is in Trash')).toBeNull()
  })
})

describe('TasksView quick add and empty state', () => {
  it('Enter creates an undated task and says where it went', async () => {
    show()
    await userEvent.type(screen.getByRole('textbox', { name: 'Add a task' }), '  Buy milk {Enter}')
    expect(createTask).toHaveBeenCalledTimes(1)
    expect(vi.mocked(createTask).mock.calls[0][1]).toEqual({ title: 'Buy milk' })
    expect(screen.getByRole('textbox', { name: 'Add a task' })).toHaveValue('')
    expect(screen.getByText('Added to No date')).toBeInTheDocument()
  })

  it('the "Added to No date" note goes away after 3 seconds', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    show()
    const input = screen.getByRole('textbox', { name: 'Add a task' })
    fireEvent.change(input, { target: { value: 'Buy milk' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(screen.getByText('Added to No date')).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(2999))
    expect(screen.getByText('Added to No date')).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(1))
    expect(screen.queryByText('Added to No date')).toBeNull()
  })

  it('a blank title creates nothing', async () => {
    show()
    await userEvent.type(screen.getByRole('textbox', { name: 'Add a task' }), '   {Enter}')
    expect(createTask).not.toHaveBeenCalled()
  })

  it('shows no "No tasks" before the first server answer', () => {
    useTasksStore.setState({ tasks: [], serverSynced: false })
    show()
    expect(screen.queryByText(/^No (finished )?tasks/)).toBeNull()
  })

  it('shows "No tasks" once the server has answered', () => {
    useTasksStore.setState({ tasks: [], serverSynced: true })
    show()
    expect(screen.getByText(/^No (finished )?tasks/)).toBeInTheDocument()
  })

  it('offline with zero tasks (cache loaded), an empty tab says "No tasks"', () => {
    vi.mocked(isOnline).mockReturnValue(false)
    useTasksStore.setState({ tasks: [], serverSynced: false })
    show()
    expect(screen.getByText(/^No (finished )?tasks/)).toBeInTheDocument()
  })

  it('offline before the cache has loaded says nothing yet', () => {
    vi.mocked(isOnline).mockReturnValue(false)
    useTasksStore.setState({ tasks: [], serverSynced: false, loaded: false })
    show()
    expect(screen.queryByText(/^No (finished )?tasks/)).toBeNull()
  })

  it('offline with a cache, an empty tab says "No tasks" without waiting', () => {
    vi.mocked(isOnline).mockReturnValue(false)
    useTasksStore.setState({ tasks: [task('Someday')], serverSynced: false })
    show()
    expect(screen.getByText(/^No (finished )?tasks/)).toBeInTheDocument()
  })
})

describe('useToday', () => {
  it('flips at midnight on the 60 s tick', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(new Date(2026, 11, 15, 23, 59, 30))
    const { result } = renderHook(() => useToday())
    expect(result.current).toBe('2026-12-15')
    act(() => vi.advanceTimersByTime(60_000))
    expect(result.current).toBe('2026-12-16')
  })

  it('updates when the page becomes visible on a new day', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(new Date(2026, 11, 15, 22, 0))
    const { result } = renderHook(() => useToday())
    vi.setSystemTime(new Date(2026, 11, 16, 8, 0))
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(result.current).toBe('2026-12-16')
  })

  it('tabs use roving tabindex and arrow keys select and focus', async () => {
    show('/tasks')
    const tabs = () => screen.getAllByRole('tab')
    expect(tabs().map((t) => t.tabIndex)).toEqual([0, -1, -1, -1])
    tabs()[0].focus()
    await userEvent.keyboard('{ArrowLeft}')
    expect(tabs()[3]).toHaveAttribute('aria-selected', 'true')
    expect(document.activeElement).toBe(tabs()[3])
    await userEvent.keyboard('{ArrowRight}')
    expect(tabs()[0]).toHaveAttribute('aria-selected', 'true')
    expect(document.activeElement).toBe(tabs()[0])
    await userEvent.keyboard('{End}')
    expect(document.activeElement).toBe(tabs()[3])
    await userEvent.keyboard('{Home}')
    expect(document.activeElement).toBe(tabs()[0])
  })

  it('arrow-key tab moves replace the history entry; clicks push one', async () => {
    function Back() { const n = useNavigate(); return <button onClick={() => n(-1)}>back</button> }
    render(
      <MemoryRouter initialEntries={['/prev', '/tasks']} initialIndex={1}>
        <Routes>
          <Route path="/tasks/:id?" element={<TasksView />} />
          <Route path="*" element={null} />
        </Routes>
        <Where /><Back />
      </MemoryRouter>,
    )
    const tabs = () => screen.getAllByRole('tab')
    tabs()[0].focus()
    await userEvent.keyboard('{ArrowRight}{ArrowRight}')
    expect(screen.getByTestId('where')).toHaveTextContent('/tasks?tab=nodate')
    await userEvent.click(screen.getByText('back'))
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/prev$/)
    cleanup()
    show('/tasks')
    await userEvent.click(tab(/^Upcoming/))
    expect(screen.getByTestId('where')).toHaveTextContent('/tasks?tab=upcoming')
  })

  it('tabs control the panel, which is labelled by the selected tab', () => {
    show('/tasks')
    const panel = screen.getByRole('tabpanel')
    for (const t of screen.getAllByRole('tab')) expect(t).toHaveAttribute('aria-controls', panel.id)
    expect(panel.id).toBeTruthy()
    expect(panel).toHaveAttribute('aria-labelledby', screen.getByRole('tab', { selected: true }).id)
  })
})

describe('TasksView smart quick add', () => {
  // Wed 2026-12-16 10:00 local
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 16, 10, 0, 0)) })
  afterEach(() => { vi.useRealTimers() })
  const box = () => screen.getByRole('textbox', { name: 'Add a task' })
  const type = (v: string) => fireEvent.change(box(), { target: { value: v } })
  const enter = () => fireEvent.keyDown(box(), { key: 'Enter' })

  it('shows no chip when no date is found', () => {
    show()
    type('Buy milk')
    expect(screen.queryByLabelText('Detected date')).toBeNull()
  })

  it('shows the chip with date, time and estimate', () => {
    show()
    type('Email Sam tomorrow 3pm')
    expect(screen.getByLabelText('Detected date')).toHaveTextContent('Thu, Dec 17 · 3:00 PM · 30 min')
    type('Pay rent friday')
    expect(screen.getByLabelText('Detected date')).toHaveTextContent('Fri, Dec 18 · 30 min')
  })

  it('Enter makes a dated task with an estimate, a future reminder, and names the tab', () => {
    show()
    type('Email Sam tomorrow 3pm')
    enter()
    expect(vi.mocked(createTask).mock.calls[0][1]).toEqual({
      title: 'Email Sam', targetDate: '2026-12-17', estimateMin: 30, reminderAt: new Date(2026, 11, 17, 15, 0).getTime(),
    })
    expect(screen.getByText('Added to Upcoming')).toBeInTheDocument()
    expect(box()).toHaveValue('')
    expect(screen.queryByLabelText('Detected date')).toBeNull()
  })

  it('a date without a time sets no reminder', () => {
    show()
    type('Pay rent friday')
    enter()
    expect(vi.mocked(createTask).mock.calls[0][1]).toEqual({ title: 'Pay rent', targetDate: '2026-12-18', estimateMin: 30 })
  })

  it('a time already past today sets no reminder, and no notice on its own tab', () => {
    show()
    type('Stretch today 9am')
    enter()
    expect(vi.mocked(createTask).mock.calls[0][1]).toEqual({ title: 'Stretch', targetDate: '2026-12-16', estimateMin: 30 })
    expect(screen.queryByText(/^Added to/)).toBeNull()
  })

  it('a repeat and a priority are shown and kept', () => {
    show()
    type('Gym every monday 7am !high')
    expect(screen.getByLabelText('Detected date')).toHaveTextContent('Mon, Dec 21 · 7:00 AM · Every week · 30 min · High priority')
    enter()
    expect(vi.mocked(createTask).mock.calls[0][1]).toEqual({
      title: 'Gym', targetDate: '2026-12-21', estimateMin: 30, reminderAt: new Date(2026, 11, 21, 7, 0).getTime(), repeat: 'weekly', priority: 3,
    })
  })

  it('a priority alone is shown, and x keeps the text as typed', () => {
    show()
    type('Buy milk !low')
    expect(screen.getByLabelText('Detected priority')).toHaveTextContent('Low priority')
    enter()
    expect(vi.mocked(createTask).mock.calls[0][1]).toEqual({ title: 'Buy milk', priority: 1 })
    type('Buy milk !low')
    fireEvent.click(screen.getByRole('button', { name: 'Ignore priority' }))
    enter()
    expect(vi.mocked(createTask).mock.calls[1][1]).toEqual({ title: 'Buy milk !low' })
  })

  it('names Today when added from another tab', () => {
    show('/tasks?tab=upcoming')
    type('Stretch today')
    enter()
    expect(screen.getByText('Added to Today')).toBeInTheDocument()
  })

  it('x ignores the date and the task is added exactly as typed', () => {
    show()
    type('Submit DTR dec 20')
    fireEvent.click(screen.getByRole('button', { name: 'Ignore date' }))
    expect(screen.queryByLabelText('Detected date')).toBeNull()
    expect(box()).toHaveValue('Submit DTR dec 20')
    enter()
    expect(vi.mocked(createTask).mock.calls[0][1]).toEqual({ title: 'Submit DTR dec 20' })
    expect(screen.getByText('Added to No date')).toBeInTheDocument()
  })

  it('a dismissed date comes back only when a different date is read', () => {
    show()
    type('Submit DTR dec 20')
    fireEvent.click(screen.getByRole('button', { name: 'Ignore date' }))
    type('Submit DTR dec 20 report')
    expect(screen.queryByLabelText('Detected date')).toBeNull()
    type('Submit DTR dec 21')
    expect(screen.getByLabelText('Detected date')).toBeInTheDocument()
  })

  it('shows the year for a far date in another year', () => {
    show()
    type('Review oct 20 2027')
    expect(screen.getByLabelText('Detected date')).toHaveTextContent('Wed, Oct 20, 2027 · 30 min')
    type('Review jan 5 2027')
    expect(screen.getByLabelText('Detected date')).toHaveTextContent('Tue, Jan 5 · 30 min')
  })

  it('drops a time that has passed today from the chip', () => {
    show()
    type('Stretch today 9am')
    expect(screen.getByLabelText('Detected date')).toHaveTextContent(/^Wed, Dec 16 · 30 min/)
  })

  it('a bare 3 means 3 PM in the chip', () => {
    show()
    type('Task at 3')
    expect(screen.getByLabelText('Detected date')).toHaveTextContent('Wed, Dec 16 · 3:00 PM · 30 min')
  })

  it('clearing the input resets a dismissed date', () => {
    show()
    type('Submit DTR dec 20')
    fireEvent.click(screen.getByRole('button', { name: 'Ignore date' }))
    type('')
    type('Submit DTR dec 20')
    expect(screen.getByLabelText('Detected date')).toBeInTheDocument()
  })

  it('the chip sits in a polite live region and the x button is 24px', () => {
    show()
    type('Pay rent friday')
    expect(screen.getByLabelText('Detected date').parentElement).toHaveAttribute('aria-live', 'polite')
    expect(screen.getByRole('button', { name: 'Ignore date' }).className).toMatch(/\bh-6\b.*\bw-6\b/)
  })

  it('the chip resets after adding', () => {
    show()
    type('Submit DTR dec 20')
    fireEvent.click(screen.getByRole('button', { name: 'Ignore date' }))
    enter()
    type('Submit DTR dec 20')
    expect(screen.getByLabelText('Detected date')).toBeInTheDocument()
  })
})

describe('TasksView groups', () => {
  const rows = (name: string) => within(screen.getByRole('heading', { name, level: 2 }).closest('div')!.parentElement!).getAllByRole('listitem').map((li) => li.getAttribute('aria-label'))
  it('Overdue and Today are apart, and Upcoming has a heading per day', async () => {
    const day = addDays(today, 5)
    useTasksStore.setState({ tasks: [...fixture, task('Soon', { targetDate: addDays(today, 1) }), task('A', { targetDate: day }), task('B', { targetDate: day })] })
    show()
    expect(rows('Overdue')).toEqual(['Late'])
    expect(rows('Today')).toEqual(['Now'])
    await userEvent.click(tab(/^Upcoming/))
    expect(rows('Tomorrow')).toEqual(['Soon'])
    const names = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent!)
    expect(names).toHaveLength(3)
    expect(rows(names[2])).toEqual(['A', 'B'])
  })
  it('no heading when everything is for today', () => {
    useTasksStore.setState({ tasks: [task('Now', { targetDate: today })] })
    show()
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull()
  })
  it('moves what is overdue to today, except a repeat counted from its day, and Undo puts it back', async () => {
    const late = addDays(today, -3)
    useTasksStore.setState({ tasks: [
      task('One', { targetDate: late, deadline: addDays(today, -2) }), task('Pills', { deadline: late, repeat: 'daily' }), task('Rent', { deadline: late, repeat: 'monthly' }), task('Now', { targetDate: today }),
    ] })
    show()
    await userEvent.click(screen.getByRole('button', { name: 'Move 2 to today' }))
    expect(vi.mocked(updateTask).mock.calls.map((c) => c.slice(1))).toEqual([['One', { targetDate: today, deadline: today }], ['Pills', { deadline: today }]])
    expect(useToastStore.getState().message).toBe('Moved 2 tasks to today.')
    vi.mocked(updateTask).mockClear()
    useToastStore.getState().action!.run()
    expect(vi.mocked(updateTask).mock.calls.map((c) => c.slice(1))).toEqual([['One', { targetDate: late, deadline: addDays(today, -2) }], ['Pills', { deadline: late }]])
  })
  it('a row shows how many subtasks are done, and opens to tick them', async () => {
    useTasksStore.setState({ tasks: [task('Trip', { targetDate: today, subtasks: { b: { title: 'Pack', done: false, order: 2 }, a: { title: 'Book', done: true, order: 1 } } })] })
    show()
    const chip = screen.getByRole('button', { name: 'Subtasks: 1 of 2 done' })
    expect(screen.queryByRole('list', { name: 'Subtasks of Trip' })).toBeNull()
    await userEvent.click(chip)
    expect(within(screen.getByRole('list', { name: 'Subtasks of Trip' })).getAllByRole('checkbox').map((c) => c.getAttribute('aria-label'))).toEqual(['Book', 'Pack'])
    await userEvent.click(screen.getByRole('checkbox', { name: 'Pack' }))
    expect(vi.mocked(patchSubtask).mock.calls[0].slice(1)).toEqual(['Trip', 'b', { done: true }])
    expect(setTaskDone).not.toHaveBeenCalled()
  })
  it('a row says how it repeats', () => {
    useTasksStore.setState({ tasks: [task('Gym', { targetDate: today, repeat: 'on 1,3' })] })
    show()
    expect(screen.getByText('Every Mon, Wed')).toBeInTheDocument()
  })
})

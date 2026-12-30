import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({ syncTracker: { run: vi.fn(), notifyPending: vi.fn() }, isOnline: vi.fn(() => true) }))
vi.mock('../../src/tasks/tasksRepo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/tasks/tasksRepo')>()),
  setTaskDone: vi.fn(),
}))
vi.mock('../../src/notes/pagesRepo', () => ({ listenLocalPages: vi.fn(), listenRemoteChanges: vi.fn() }))

import { routeFadeKey } from '../../src/layout/AppShell'
import { useToastStore } from '../../src/ui/toast'
import { setTaskDone } from '../../src/tasks/tasksRepo'
import { TasksView } from '../../src/tasks/TasksView'
import { useTasksStore } from '../../src/tasks/tasksStore'
import type { Task } from '../../src/tasks/taskModel'

afterEach(() => {
  cleanup()
  delete document.documentElement.dataset.motion
})

const base: Task = {
  id: 't1', title: 'Pop', notes: '', priority: 0, deadline: null, targetDate: null, estimateMin: null, limitMin: null,
  actualMin: null, status: 'open', reminderAt: null, repeat: 'none', pageId: null, seriesId: null,
  completedAt: null, updatedAt: 0, syncedAt: null, deletedAt: null,
}

function ghostSetup(motion: string) {
  document.documentElement.dataset.motion = motion
  vi.mocked(setTaskDone).mockImplementation((_ctx, t) => {
    useTasksStore.setState({ tasks: useTasksStore.getState().tasks.map((x) => (x.id === t.id ? { ...x, status: 'done' as const } : x)) })
  })
  useTasksStore.setState({ uid: 'u', loaded: true, serverSynced: true, tasks: [base, { ...base, id: 't2', title: 'Other' }] })
  render(<MemoryRouter initialEntries={['/tasks?tab=nodate']}><Routes><Route path="/tasks/:id?" element={<TasksView />} /></Routes></MemoryRouter>)
}

it('ticking under motion on leaves a visual ghost; the real task is in Done at once', async () => {
  ghostSetup('on')
  await userEvent.click(screen.getByLabelText('Done: Pop'))
  expect(screen.getByRole('tab', { name: /^Done 1$/ })).toBeInTheDocument()
  expect(screen.queryByLabelText('Done: Pop')).toBeNull()
  const ghost = document.querySelector('[data-ghost]')!
  expect(ghost).toHaveAttribute('aria-hidden', 'true')
  expect(ghost).toHaveClass('pointer-events-none')
  expect(ghost).toHaveTextContent('Pop')
  expect(ghost.querySelector('.fx-draw')).not.toBeNull()
  expect(ghost.querySelector('input')).toBeNull()
  await waitFor(() => expect(document.querySelector('[data-ghost]')).toBeNull())
})

it('the ghost starts at the height of the row it replaces', async () => {
  const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ height: 52 } as DOMRect)
  ghostSetup('on')
  await userEvent.click(screen.getByLabelText('Done: Pop'))
  expect((document.querySelector('[data-ghost]') as HTMLElement).style.getPropertyValue('--ghost-h')).toBe('52px')
  rect.mockRestore()
})

it('two tasks with the same title: the ghost takes the ticked row\'s height', async () => {
  const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return { height: this.getAttribute('data-task-id') === 't2' ? 70 : 40 } as DOMRect
  })
  document.documentElement.dataset.motion = 'on'
  vi.mocked(setTaskDone).mockImplementation((_ctx, t) => {
    useTasksStore.setState({ tasks: useTasksStore.getState().tasks.map((x) => (x.id === t.id ? { ...x, status: 'done' as const } : x)) })
  })
  useTasksStore.setState({ uid: 'u', loaded: true, serverSynced: true, tasks: [base, { ...base, id: 't2' }] })
  render(<MemoryRouter initialEntries={['/tasks?tab=nodate']}><Routes><Route path="/tasks/:id?" element={<TasksView />} /></Routes></MemoryRouter>)
  await userEvent.click(screen.getAllByLabelText('Done: Pop')[1])
  expect((document.querySelector('[data-ghost]') as HTMLElement).style.getPropertyValue('--ghost-h')).toBe('70px')
  rect.mockRestore()
})

it('switching tab right after ticking shows no ghost on the new tab', async () => {
  ghostSetup('on')
  await userEvent.click(screen.getByLabelText('Done: Pop'))
  await userEvent.click(screen.getByRole('tab', { name: /^Today/ }))
  expect(document.querySelector('[data-ghost]')).toBeNull()
  await userEvent.click(screen.getByRole('tab', { name: /^No date/ }))
  expect(document.querySelector('[data-ghost]')).toBeNull()
})

it('under reduced or off there is no ghost', async () => {
  for (const m of ['off', 'reduced']) {
    ghostSetup(m)
    await userEvent.click(screen.getByLabelText('Done: Pop'))
    expect(document.querySelector('[data-ghost]')).toBeNull()
    expect(screen.getByRole('tab', { name: /^Done 1$/ })).toBeInTheDocument()
    cleanup()
    useTasksStore.setState({ tasks: [] })
  }
})

it('the route fade key ignores the open task, page and review date', () => {
  expect(routeFadeKey('/tasks')).toBe('tasks')
  expect(routeFadeKey('/tasks/abc')).toBe('tasks')
  expect(routeFadeKey('/page/a')).toBe(routeFadeKey('/page/b'))
  expect(routeFadeKey('/page/a/history')).not.toBe(routeFadeKey('/page/a'))
  expect(routeFadeKey('/review/2026-01-01')).toBe('review')
})

it('Undo right after ticking leaves no stray ghost and one row (Q-6)', async () => {
  ghostSetup('on')
  vi.mocked(setTaskDone).mockImplementation((_ctx, t, done) => {
    useTasksStore.setState({ tasks: useTasksStore.getState().tasks.map((x) => (x.id === t.id ? { ...x, status: done ? ('done' as const) : ('open' as const) } : x)) })
  })
  await userEvent.click(screen.getByLabelText('Done: Pop'))
  expect(document.querySelector('[data-ghost]')).not.toBeNull()
  act(() => useToastStore.getState().action!.run())
  expect(document.querySelector('[data-ghost]')).toBeNull()
  expect(screen.getAllByText('Pop')).toHaveLength(1)
  expect(screen.getByLabelText('Done: Pop')).not.toBeChecked()
})

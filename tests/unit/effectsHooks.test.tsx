import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('../../src/firebase/app', () => ({ db: {} }))
vi.mock('../../src/sync/index', () => ({ syncTracker: { run: vi.fn(), notifyPending: vi.fn() }, isOnline: vi.fn(() => true) }))
vi.mock('../../src/tasks/tasksRepo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/tasks/tasksRepo')>()),
  setTaskDone: vi.fn(),
}))
vi.mock('../../src/notes/pagesRepo', () => ({ listenLocalPages: vi.fn(), listenRemoteChanges: vi.fn() }))

import { routeFadeKey } from '../../src/layout/AppShell'
import { setTaskDone } from '../../src/tasks/tasksRepo'
import { TaskRow, toggleDone } from '../../src/tasks/TaskRow'
import { useTasksStore } from '../../src/tasks/tasksStore'
import type { Task } from '../../src/tasks/taskModel'

afterEach(cleanup)

const base: Task = {
  id: 't1', title: 'Pop', notes: '', priority: 0, deadline: null, targetDate: null, estimateMin: null, limitMin: null,
  actualMin: null, status: 'open', reminderAt: null, repeat: 'none', pageId: null, seriesId: null,
  completedAt: null, updatedAt: 0, syncedAt: null, deletedAt: null,
}

it('a task just ticked pops, one that was already done does not; the write is not deferred', () => {
  useTasksStore.setState({ uid: 'u' })
  toggleDone(base, true)
  expect(setTaskDone).toHaveBeenCalledTimes(1)
  const row = (t: Task) => <MemoryRouter><ul><TaskRow task={t} today="2026-01-01" href="/x" /></ul></MemoryRouter>
  render(row({ ...base, status: 'done' }))
  expect(screen.getByLabelText('Done: Pop')).toHaveClass('fx-pop')
  cleanup()
  render(row({ ...base, id: 't2', status: 'done' }))
  expect(screen.getByLabelText('Done: Pop')).not.toHaveClass('fx-pop')
})

it('the route fade key ignores the open task, page and review date', () => {
  expect(routeFadeKey('/tasks')).toBe('tasks')
  expect(routeFadeKey('/tasks/abc')).toBe('tasks')
  expect(routeFadeKey('/page/a')).toBe(routeFadeKey('/page/b'))
  expect(routeFadeKey('/page/a/history')).not.toBe(routeFadeKey('/page/a'))
  expect(routeFadeKey('/review/2026-01-01')).toBe('review')
})

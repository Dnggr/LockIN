import { updateTask, type TaskInput } from '../tasks/tasksRepo'
import { useTasksStore } from '../tasks/tasksStore'
import type { Task } from '../tasks/taskModel'
import { showToast } from '../ui/toast'
import { saveCalendar, writeEvents } from './eventsRepo'
import { useEventsStore } from './eventsStore'
import { undoWrites, type Write } from './eventEdits'

/** Writes, and offers to take it back. */
export function commitWrites(writes: Write[], message: string, andUndo?: () => void): void {
  const { events, ctx } = useEventsStore.getState()
  writeEvents(ctx(), writes)
  showToast(message, { action: { label: 'Undo', run: () => { writeEvents(ctx(), undoWrites(writes, events, Date.now())); andUndo?.() } } })
}

export function commitTask(task: Task, patch: Partial<TaskInput>, message: string): void {
  const ctx = useTasksStore.getState().ctx()
  updateTask(ctx, task.id, patch)
  const was = task as unknown as Record<string, unknown>
  const back = Object.fromEntries(Object.keys(patch).map((k) => [k, was[k] ?? null])) as Partial<TaskInput>
  showToast(message, { action: { label: 'Undo', run: () => updateTask(ctx, task.id, back) } })
}

/** The calendar goes, its events go to Trash. */
export function deleteCalendar(id: string, name: string): void {
  const { events, ctx } = useEventsStore.getState()
  const now = Date.now()
  saveCalendar(ctx(), id, { removed: true })
  commitWrites(events.filter((e) => e.calendarId === id && e.deletedAt === null).map((e) => ({ id: e.id, set: { deletedAt: now, undoTrashed: false } })), `${name} deleted.`, () => saveCalendar(ctx(), id, { removed: false }))
}

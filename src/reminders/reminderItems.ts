import { endsAt, type TimerState } from '../focus/timerModel'
import type { ScheduleItem } from '../platform'
import type { Task } from '../tasks/taskModel'

const TIMER_TEXT: Record<'work' | 'break', { title: string; body: string }> = {
  work: { title: 'Focus block done', body: 'Take a 5 minute break.' },
  break: { title: 'Break over', body: 'Start the next block when ready.' },
}

/** The list main schedules: open task reminders plus the running timer's end. */
export function reminderItems(tasks: Task[], timer: TimerState | null): ScheduleItem[] {
  const items: ScheduleItem[] = tasks
    .filter((t) => t.status === 'open' && t.deletedAt === null && t.reminderAt !== null)
    .map((t) => ({ id: `task:${t.id}@${t.reminderAt}`, at: t.reminderAt as number, title: t.title, body: 'Reminder', route: `/tasks/${t.id}` }))
  const at = timer ? endsAt(timer) : null
  if (timer && at !== null) {
    const id = `timer:${timer.startedAt}:${timer.kind}:${timer.extended ? 1 : 0}`
    items.push(
      timer.kind === 'task'
        ? { id, at, title: "Time's up.", body: timer.title, route: `/tasks/${timer.taskId}` }
        : { id, at, ...TIMER_TEXT[timer.kind], route: '/focus' },
    )
  }
  return items
}

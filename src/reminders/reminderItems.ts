import { reminderTimes, type CalEvent } from '../calendar/eventModel'
import { endsAt, type TimerState } from '../focus/timerModel'
import type { ScheduleItem } from '../platform'
import { addDays, todayStr } from '../tasks/dates'
import type { Task } from '../tasks/taskModel'
import { timeLabel } from './reminderLabel'

const TIMER_TEXT: Record<'work' | 'break', { title: string; body: string }> = {
  work: { title: 'Focus block done', body: 'Take a 5 minute break.' },
  break: { title: 'Break over', body: 'Start the next block when ready.' },
}

/** How far ahead event reminders are set. The list is made again while the app runs, so this only counts for a closed app. */
export const EVENT_DAYS_AHEAD = 60
/** The longest an event can be reminded of before it starts: 4 weeks. */
export const MAX_REMIND_DAYS = 28

/** Whole days, not from this minute on: the list stays the same until the day changes. */
export function eventReminders(events: CalEvent[], now: number): ScheduleItem[] {
  const today = todayStr(new Date(now))
  // Yesterday's too: a computer that was off still shows what it missed in the last 24 hours.
  const from = new Date(now - 86_400_000).setHours(0, 0, 0, 0)
  const to = new Date(now + EVENT_DAYS_AHEAD * 86_400_000).setHours(23, 59, 59, 0)
  const items = new Map<string, ScheduleItem>()
  for (const e of events) {
    for (const { at, date } of reminderTimes(e, addDays(today, -2), addDays(today, EVENT_DAYS_AHEAD + MAX_REMIND_DAYS))) {
      // Set after its time had passed (made, imported or changed later that day): nothing to remind of any more.
      if (at < from || at > to || at <= e.updatedAt) continue
      const id = `event:${e.id}@${at}`
      const [y, m, d] = date.split('-').map(Number)
      const day = new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
      const [h, min] = (e.time ?? '0:0').split(':').map(Number)
      const when = e.time === null ? day : `${day}, ${timeLabel(new Date(y, m - 1, d, h, min).getTime())}`
      items.set(id, { id, at, title: e.title || '(No title)', body: e.place ? `${when}, ${e.place}` : when, route: `/calendar?view=day&d=${date}&event=${encodeURIComponent(e.id)}` })
    }
  }
  return [...items.values()]
}

/** The list main schedules: open task reminders, event reminders and the running timer's end. */
export function reminderItems(tasks: Task[], timer: TimerState | null, events: CalEvent[] = [], now = Date.now()): ScheduleItem[] {
  const items: ScheduleItem[] = tasks
    .filter((t) => t.status === 'open' && t.deletedAt === null && t.reminderAt !== null)
    .map((t) => ({ id: `task:${t.id}@${t.reminderAt}`, at: t.reminderAt as number, title: t.title, body: 'Reminder', route: `/tasks/${t.id}` }))
  items.push(...eventReminders(events, now))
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

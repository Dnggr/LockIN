import { timeLabel } from '../reminders/reminderLabel'
import { daysBetween, type DateStr } from '../tasks/dates'
import { reminderOnDay, taskDay, type Task } from '../tasks/taskModel'
import { calendarOf, TASKS_ID, type Calendar } from './calendars'
import { COLORS } from './colors'
import { DAY_MIN, lastDay, localMs, occurrences, toMin, toTime, type CalEvent } from './eventModel'

/** Length of a planned task without an estimate. */
export const TASK_MIN = 30
export const NO_TITLE = '(No title)'

/** One thing drawn on the calendar: an event on one of its days, a task, or the deadline of a task planned elsewhere. */
export interface Item {
  key: string
  kind: 'event' | 'task' | 'deadline'
  title: string
  /** Hex, see colors.ts. */
  color: string
  date: DateStr
  /** Minutes past midnight, or null for all day. */
  min: number | null
  minutes: number
  days: number
  done: boolean
  /** A time to show on something that has no place on the hour grid: a task's reminder. */
  hint: number | null
  event?: CalEvent
  task?: Task
}

/** In the row above the hours: all day, or a day long and more. */
export const inLane = (i: Pick<Item, 'min' | 'minutes'>) => i.min === null || i.minutes >= DAY_MIN
export const itemEnd = (i: Pick<Item, 'date' | 'min' | 'minutes' | 'days'>): DateStr =>
  lastDay({ date: i.date, time: i.min === null ? null : toTime(i.min), minutes: i.minutes, days: i.days })

export function eventItem(event: CalEvent, date: DateStr, calendars: Calendar[]): Item {
  return {
    key: `event:${event.id}@${date}`, kind: 'event', title: event.title || NO_TITLE, color: COLORS[event.color ?? calendarOf(calendars, event.calendarId).color].hex,
    date, min: event.time === null ? null : toMin(event.time), minutes: event.minutes, days: event.days, done: false, hint: null, event,
  }
}

export function taskItem(task: Task, date: DateStr, color: string): Item {
  const at = reminderOnDay(task)
  return {
    key: `task:${task.id}`, kind: 'task', title: task.title || 'Untitled', color, date,
    min: task.startTime ? toMin(task.startTime) : null, minutes: task.estimateMin ?? TASK_MIN, days: 1, done: task.status === 'done',
    hint: at === null || task.startTime || task.status === 'done' ? null : new Date(at).getHours() * 60 + new Date(at).getMinutes(), task,
  }
}

/** Everything to draw from `from` to `to`, in the order a day lists it. */
export function calendarItems(events: CalEvent[], calendars: Calendar[], tasks: Task[], from: DateStr, to: DateStr): Item[] {
  const out: Item[] = []
  for (const e of events) {
    if (e.deletedAt !== null || calendarOf(calendars, e.calendarId).hidden) continue
    for (const { date } of occurrences(e, from, to)) out.push(eventItem(e, date, calendars))
  }
  const own = calendars.find((c) => c.id === TASKS_ID)
  if (own && !own.hidden) {
    const inView = (d: DateStr | null): d is DateStr => d !== null && d >= from && d <= to
    for (const t of tasks) {
      if (t.deletedAt !== null) continue
      const day = taskDay(t)
      if (inView(day)) out.push(taskItem(t, day, COLORS[own.color].hex))
      if (t.targetDate !== null && t.deadline !== t.targetDate && inView(t.deadline)) {
        out.push({ ...taskItem(t, t.deadline, COLORS[own.color].hex), key: `deadline:${t.id}`, kind: 'deadline', min: null, hint: null })
      }
    }
  }
  return out.sort(byDayOrder)
}

/** Longer ones first, so bars over several days line up; then all-day events, then by time, then tasks without a time. */
function byDayOrder(a: Item, b: Item): number {
  const span = (i: Item) => (inLane(i) ? daysBetween(i.date, itemEnd(i)) : 0)
  const rank = (i: Item) => (i.kind === 'deadline' ? DAY_MIN + 1 : i.min ?? i.hint ?? (i.kind === 'event' ? -1 : DAY_MIN))
  return span(b) - span(a) || rank(a) - rank(b) || (b.task?.priority ?? 0) - (a.task?.priority ?? 0) || a.title.localeCompare(b.title) || (a.key < b.key ? -1 : 1)
}

export const minLabel = (min: number): string => timeLabel(localMs('2026-01-05', ((min % DAY_MIN) + DAY_MIN) % DAY_MIN))
/** '9:00 AM to 10:30 AM' */
export const rangeLabel = (min: number, minutes: number): string => `${minLabel(min)} to ${minLabel(min + minutes)}`

/** What a screen reader says, and the tooltip. */
export function itemLabel(i: Item): string {
  const what = i.kind === 'deadline' ? `Deadline: ${i.title}` : i.title
  const when = i.min !== null ? rangeLabel(i.min, i.minutes) : i.hint !== null ? minLabel(i.hint) : ''
  return [what, when, i.event?.place].filter(Boolean).join(', ')
}

/** Is any of it on this day? */
export const onDay = (i: Item, day: DateStr) => i.date <= day && itemEnd(i) >= day
/** The part of a timed item that lies on `day`, in minutes past its midnight. */
export function partOn(i: Item, day: DateStr): { from: number; to: number } | null {
  if (inLane(i) || !onDay(i, day)) return null
  const start = (i.min as number) - daysBetween(i.date, day) * DAY_MIN
  return { from: Math.max(0, start), to: Math.min(DAY_MIN, start + i.minutes) }
}

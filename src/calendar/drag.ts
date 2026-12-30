import { addDays, daysBetween, type DateStr } from '../tasks/dates'
import type { TaskInput } from '../tasks/tasksRepo'
import { limitFor, taskDay, type Task } from '../tasks/taskModel'
import { atMinute, DAY_MIN, toTime, type EventFields } from './eventModel'
import { inLane, TASK_MIN, type Item } from './items'
import { rescheduleTo } from './reschedule'

export const STEP = 15
export const CLICK_MIN = 60

/** Where the pointer is: a day, and on the hour grid the minute. `month` keeps an item's time, `lane` takes it away. */
export interface Spot { zone: 'time' | 'lane' | 'month'; day: DateStr; min: number }
export interface When { date: DateStr; min: number | null; minutes: number; days: number }

const snap = (min: number) => Math.round(min / STEP) * STEP
const whenOf = ({ date, min, minutes, days }: Item): When => ({ date, min, minutes, days })

/** The item picked up at `from` and held over `to`. */
export function moved(item: Item, from: Spot, to: Spot): When {
  const was = whenOf(item)
  const by = daysBetween(from.day, to.day)
  if (to.zone === 'month') return { ...was, date: addDays(item.date, from.zone === 'month' ? by : daysBetween(item.date, to.day)) }
  if (to.zone === 'lane') {
    if (from.zone === 'lane') return { ...was, date: addDays(item.date, by) }
    return { ...was, date: to.day, min: null, days: 1 }
  }
  // From the row above: it starts where it is dropped.
  if (from.zone !== 'time' || inLane(item)) {
    const minutes = item.min === null ? (item.kind === 'event' ? CLICK_MIN : item.minutes) : Math.min(item.minutes, DAY_MIN - STEP)
    return { date: to.day, min: Math.min(snap(to.min), DAY_MIN - STEP), minutes, days: 1 }
  }
  // Held where it was grabbed. Dates carry over midnight.
  const start = (item.min as number) + snap(to.min - from.min)
  const at = atMinute(addDays(item.date, by), start)
  return { ...was, date: at.date, min: at.min }
}

/** Its lower edge pulled to `to`. */
export function resized(item: Item, to: Spot): When {
  const was = whenOf(item)
  if (item.min === null) return was
  const end = daysBetween(item.date, to.day) * DAY_MIN + snap(to.min)
  return { ...was, minutes: Math.max(STEP, end - item.min) }
}

/** Empty space from `from` to `to`, in either direction. */
export function drawn(from: Spot, to: Spot): When {
  const [a, b] = from.day <= to.day ? [from, to] : [to, from]
  if (from.zone !== 'time') return { date: a.day, min: null, minutes: CLICK_MIN, days: daysBetween(a.day, b.day) + 1 }
  // One column: Google Calendar too makes a longer one only by pulling its edge.
  const y = to.zone !== 'time' ? from.min : to.min
  const low = Math.floor(Math.min(from.min, y) / STEP) * STEP
  const high = Math.ceil(Math.max(from.min, y) / STEP) * STEP
  return { date: from.day, min: Math.min(low, DAY_MIN - STEP), minutes: Math.max(STEP, high - low), days: 1 }
}

/** A click on empty space: an hour from the half hour clicked, or the whole day. */
export function clicked(at: Spot): When {
  if (at.zone !== 'time') return { date: at.day, min: null, minutes: CLICK_MIN, days: 1 }
  return { date: at.day, min: Math.min(Math.floor(at.min / 30) * 30, DAY_MIN - CLICK_MIN), minutes: CLICK_MIN, days: 1 }
}

export const sameWhen = (a: When, b: When) => a.date === b.date && a.min === b.min && a.minutes === b.minutes && a.days === b.days

export const eventPatch = (w: When): Pick<EventFields, 'date' | 'time' | 'minutes' | 'days'> =>
  ({ date: w.date, time: w.min === null ? null : toTime(w.min), minutes: w.minutes, days: w.days })

/** A task has a day and maybe a start; its length is its estimate, which a dated task needs. */
export function taskPatch(t: Task, w: When, pct: 50 | 75 | 100): Partial<TaskInput> {
  const patch: Partial<TaskInput> = {}
  const day = taskDay(t)
  if (day === null) patch.targetDate = w.date
  else if (day !== w.date) Object.assign(patch, rescheduleTo(t, w.date))
  const start = w.min === null ? null : toTime(w.min)
  if (start !== (t.startTime ?? null)) patch.startTime = start
  const minutes = w.min === null ? t.estimateMin ?? TASK_MIN : w.minutes
  if (minutes !== t.estimateMin) {
    patch.estimateMin = minutes
    // A limit the user set by hand stays.
    if (t.estimateMin === null || t.limitMin === null || t.limitMin === limitFor(t.estimateMin, pct)) patch.limitMin = limitFor(minutes, pct)
  }
  return patch
}

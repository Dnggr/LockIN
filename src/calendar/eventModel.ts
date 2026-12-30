import { addDays, type DateStr } from '../tasks/dates'
import type { ColorId } from './colors'
import { parseRule, ruleDates } from './rrule'

export const DAY_MIN = 1440
export const MAX_REMINDERS = 5

/** What the user sets. Times are clock times: 9:00 stays 9:00 in another time zone. */
export interface EventFields {
  title: string
  notes: string
  place: string
  calendarId: string
  /** Null: the color of its calendar. */
  color: ColorId | null
  /** The first day. */
  date: DateStr
  /** 'HH:MM', or null for all day. */
  time: string | null
  /** Length of a timed event. */
  minutes: number
  /** Length of an all-day event, at least 1. */
  days: number
  /** RRULE text, or null when it happens once. */
  rrule: string | null
  /** Minutes before the start; for an all-day event before its midnight (-540 is 9:00 on the day). */
  reminders: number[]
}

export interface CalEvent extends EventFields {
  id: string
  /** Days of the series that do not happen: deleted, or changed into an event of their own. */
  skips: Record<DateStr, true>
  /** On a changed occurrence: the series it came from, and the day it had there. */
  seriesId: string | null
  seriesDay: DateStr | null
  updatedAt: number
  deletedAt: number | null
  /** Trashed by Undo: not shown in Trash. */
  undoTrashed?: boolean
}

export interface Occurrence { event: CalEvent; date: DateStr }

export const toMin = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
export const toTime = (min: number): string => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

/** A date and minutes past its midnight, which may lie on another day. */
export function atMinute(date: DateStr, min: number): { date: DateStr; min: number } {
  const over = Math.floor(min / DAY_MIN)
  return { date: over === 0 ? date : addDays(date, over), min: min - over * DAY_MIN }
}

type When = Pick<EventFields, 'date' | 'time' | 'minutes' | 'days'>

/** Its last day. An event that ends at midnight does not reach into the next day. */
export function lastDay(e: When): DateStr {
  if (e.time === null) return addDays(e.date, e.days - 1)
  return atMinute(e.date, toMin(e.time) + Math.max(0, e.minutes - 1)).date
}

export function localMs(date: DateStr, min: number): number {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d, 0, min).getTime()
}

/** Every time an event happens that touches the days `from` to `to`. */
export function occurrences(event: CalEvent, from: DateStr, to: DateStr): Occurrence[] {
  if (event.deletedAt !== null) return []
  const rule = event.rrule === null ? null : parseRule(event.rrule)
  if (rule === null) return event.date <= to && lastDay(event) >= from ? [{ event, date: event.date }] : []
  const lead = event.time === null ? event.days - 1 : Math.floor((toMin(event.time) + Math.max(0, event.minutes - 1)) / DAY_MIN)
  return ruleDates(event.date, rule, addDays(from, -lead), to)
    .filter((d) => event.skips[d] !== true)
    .map((date) => ({ event, date }))
}

/** When its reminders ring between two moments, soonest first. */
export function reminderTimes(event: CalEvent, from: DateStr, to: DateStr): { at: number; date: DateStr }[] {
  if (event.reminders.length === 0) return []
  const start = event.time === null ? 0 : toMin(event.time)
  return occurrences(event, from, to)
    .flatMap(({ date }) => event.reminders.map((before) => ({ date, at: localMs(date, start - before) })))
    .sort((a, b) => a.at - b.at)
}

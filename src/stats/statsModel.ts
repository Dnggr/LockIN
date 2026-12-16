// Pure functions behind the Stats page. Dates are injected, never read from the clock.
// Everything is bucketed by the user's local calendar day (see tasks/dates.ts).
import type { FocusSession } from '../focus/focusStore'
import { dayRange, series, sleepHours, type HealthDay } from '../health/healthModel'
import { isScheduled, type Habit } from '../motivation/motivationModel'
import { daysBetween, todayStr, type DateStr } from '../tasks/dates'
import type { Task } from '../tasks/taskModel'
import { activeOjtLog, entryHours, type HoursEntry, type HoursLog } from '../templates/ojtModel'

export type StatsRange = 7 | 30 | 90
export const RANGES: readonly StatsRange[] = [7, 30, 90]
/** The OJT target when no hours log exists yet. A log stores its own target, which wins. */
export const OJT_DEFAULT_TARGET = 486
export const HEATMAP_DAYS = 84

export const localDay = (ms: number): DateStr => todayStr(new Date(ms))

/** `days` dates ending at endDate, oldest first. */
export const rangeDates = (endDate: DateStr, days: number): DateStr[] => dayRange(endDate, days)

export const sum = (v: readonly number[]): number => v.reduce((a, b) => a + b, 0)

export function averageOf(v: readonly (number | null)[]): number | null {
  const real = v.filter((x): x is number => x !== null)
  return real.length === 0 ? null : sum(real) / real.length
}

function perDay(dates: DateStr[], items: { day: DateStr; amount: number }[]): number[] {
  const at = new Map(dates.map((d, i) => [d, i]))
  const out = dates.map(() => 0)
  for (const { day, amount } of items) {
    const i = at.get(day)
    if (i !== undefined) out[i] += amount
  }
  return out
}

/**
 * Focus minutes per local day. A session that runs past midnight counts wholly toward the day it
 * started: sessions are stored as one start time and a minutes total, and a day-split would invent
 * a boundary the timer never saw.
 */
export function focusPerDay(sessions: FocusSession[], dates: DateStr[]): number[] {
  return perDay(dates, sessions.map((s) => ({ day: localDay(s.startedAt), amount: s.minutes })))
}

/** Tasks completed per local day (by completedAt). Open, deleted and undated tasks are skipped. */
export function tasksDonePerDay(tasks: Task[], dates: DateStr[]): number[] {
  return perDay(
    dates,
    tasks
      .filter((t) => t.status === 'done' && t.deletedAt === null && t.completedAt !== null)
      .map((t) => ({ day: localDay(t.completedAt as number), amount: 1 })),
  )
}

export interface OjtSeries {
  /** Cumulative hours at the end of each date, counting everything logged before the range too. */
  values: number[]
  total: number
  target: number
  hasData: boolean
}

/** The app's active log (oldest live) and its entries up to the range end, so the total matches the chart's last point. */
export function ojtCumulative(logs: HoursLog[], entries: HoursEntry[], dates: DateStr[]): OjtSeries {
  const log = activeOjtLog(logs)
  const target = log ? log.targetHours : OJT_DEFAULT_TARGET
  const end = dates[dates.length - 1]
  const mine = log ? entries.filter((e) => e.logId === log.id && e.deletedAt === null && e.date <= end) : []
  const total = sum(mine.map(entryHours))
  const byDay = new Map<DateStr, number>()
  let before = 0
  for (const e of mine) {
    const h = entryHours(e)
    if (dates.length === 0 || e.date < dates[0]) before += h
    else byDay.set(e.date, (byDay.get(e.date) ?? 0) + h)
  }
  let run = before
  const values = dates.map((d) => (run += byDay.get(d) ?? 0))
  return { values, total, target, hasData: mine.length > 0 }
}

/** A night of 0 h (start equals end) or over 16 h is a slip of the clock, not sleep: no data. */
export const SLEEP_MAX_HOURS = 16
export const sleepSeries = (days: HealthDay[], dates: DateStr[]) =>
  series(days, dates, (d) => {
    const h = sleepHours(d.sleepStart, d.sleepEnd)
    return h !== null && h > 0 && h <= SLEEP_MAX_HOURS ? h : null
  })
export const moodSeries = (days: HealthDay[], dates: DateStr[]) => series(days, dates, (d) => d.mood)

/** done = checked in (even off-schedule); missed = scheduled and not done; off = not scheduled, before the habit existed, or after today. */
export type HabitCellState = 'done' | 'missed' | 'off'
export interface HabitCell { date: DateStr; state: HabitCellState }
export interface HabitRow { id: string; name: string; cells: HabitCell[] }

export function habitGrid(habits: Habit[], today: DateStr, days = HEATMAP_DAYS): HabitRow[] {
  const dates = dayRange(today, days)
  return habits
    .filter((h) => h.deletedAt === null)
    .map((h) => {
      const created = localDay(h.createdAt)
      return {
        id: h.id,
        name: h.name,
        cells: dates.map((date): HabitCell => {
          if (h.checkins[date]) return { date, state: 'done' }
          const live = daysBetween(created, date) >= 0
          return { date, state: live && isScheduled(h, date) ? 'missed' : 'off' }
        }),
      }
    })
}

/** An axis from 0 to a clean max in at most four steps. */
export function niceScale(max: number): { max: number; ticks: number[] } {
  if (!(max > 0)) return { max: 4, ticks: [0, 1, 2, 3, 4] }
  for (let mag = 1; ; mag *= 10) {
    for (const f of [1, 2, 5]) {
      const step = f * mag
      const n = Math.ceil(max / step)
      if (n <= 4) return { max: step * n, ticks: Array.from({ length: n + 1 }, (_, i) => i * step) }
    }
  }
}


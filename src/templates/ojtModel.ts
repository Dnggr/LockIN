import { addDays, type DateStr } from '../tasks/dates'

export interface HoursLog { id: string; name: string; targetHours: number; createdAt: number; deletedAt: number | null }
export interface HoursEntry {
  id: string
  logId: string
  date: DateStr
  timeIn: string
  timeOut: string
  breakMin: number
  work: string
  createdAt: number
  deletedAt: number | null
}

/** The log the app shows (Today, OJT page, Stats): the oldest live one. */
export function activeOjtLog(logs: HoursLog[]): HoursLog | undefined {
  return logs.filter((l) => l.deletedAt === null).sort((a, b) => a.createdAt - b.createdAt)[0]
}

const toMin = (t: string): number => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

/** Hours worked: the span from in to out (past midnight if out is earlier), minus the break, never below 0. */
export function entryHours(e: Pick<HoursEntry, 'timeIn' | 'timeOut' | 'breakMin'>): number {
  const span = (toMin(e.timeOut) - toMin(e.timeIn) + 1440) % 1440
  return Math.max(0, (span - e.breakMin) / 60)
}

/** The nth Monday–Friday day after `from` (n ≥ 1). */
export function addWorkdays(from: DateStr, n: number): DateStr {
  const [y, m, d] = from.split('-').map(Number)
  let dow = new Date(y, m - 1, d).getDay()
  let date = from
  let left = n
  while (left > 0) {
    date = addDays(date, 1)
    dow = (dow + 1) % 7
    if (dow !== 0 && dow !== 6) left--
  }
  return date
}

export interface LogSummary {
  total: number
  remaining: number
  avgPerDay: number | null
  finish: DateStr | 'done' | null
  perDay: { date: DateStr; hours: number }[]
}

export function logSummary(log: HoursLog, entries: HoursEntry[], today: DateStr): LogSummary {
  const live = entries.filter((e) => e.logId === log.id && e.deletedAt === null)
  const byDay = new Map<DateStr, number>()
  let total = 0
  for (const e of live) {
    const h = entryHours(e)
    total += h
    byDay.set(e.date, (byDay.get(e.date) ?? 0) + h)
  }
  const perDay = [...byDay].map(([date, hours]) => ({ date, hours })).sort((a, b) => (a.date < b.date ? -1 : 1))
  const remaining = Math.max(0, log.targetHours - total)
  const avgPerDay = perDay.length ? total / perDay.length : null
  let finish: LogSummary['finish'] = null
  if (live.length > 0) {
    if (remaining === 0) finish = 'done'
    else if (avgPerDay !== null && avgPerDay > 0) finish = addWorkdays(today, Math.ceil(remaining / avgPerDay))
  }
  return { total, remaining, avgPerDay, finish, perDay }
}

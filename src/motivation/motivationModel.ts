import { addDays, daysBetween, todayStr, type DateStr } from '../tasks/dates'
import { BUILTIN_QUOTES } from './builtinQuotes'

/** id null = built-in. deletedAt is only set on the user's own quotes. */
export interface Quote { id: string | null; text: string; author: string; createdAt: number; deletedAt?: number | null }
export interface Habit {
  id: string
  name: string
  /** 0 = Sunday ... 6 = Saturday, sorted. */
  days: number[]
  checkins: Record<DateStr, true>
  createdAt: number
  deletedAt: number | null
}
export interface Goal {
  id: string
  name: string
  target: number
  current: number
  unit: string
  createdAt: number
  deletedAt: number | null
}

/** Classic djb2 string hash as an unsigned 32-bit integer. */
export function djb2(s: string): number {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0
  return h
}

/** userQuotes: the live ones. Built-ins first, then the user's by createdAt. */
export function quoteOfDay(date: DateStr, userQuotes: Quote[]): Quote {
  // M9: a quote added today waits for tomorrow, so the quote on screen does not change under the user.
  const [y, m, d] = date.split('-').map(Number)
  const dayStart = new Date(y, m - 1, d).getTime()
  const own = userQuotes.filter((q) => q.createdAt < dayStart).sort((a, b) => a.createdAt - b.createdAt)
  const list: Quote[] = [...BUILTIN_QUOTES.map((q) => ({ id: null, text: q.text, author: q.author, createdAt: 0 })), ...own]
  return list[djb2(date) % list.length]
}

function weekday(date: DateStr): number {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).getDay()
}

export function isScheduled(h: Habit, date: DateStr): boolean {
  return h.days.includes(weekday(date))
}

const STREAK_LOOKBACK = 366

export function streak(h: Habit, today: DateStr): number {
  const created = todayStr(new Date(h.createdAt))
  let count = 0
  for (let i = 0; i < STREAK_LOOKBACK; i++) {
    const d = addDays(today, -i)
    if (daysBetween(created, d) < 0) break
    if (!isScheduled(h, d)) continue
    if (h.checkins[d]) count++
    else if (i === 0) continue // today still open: does not break the streak
    else break
  }
  return count
}

export function goalProgress(g: Goal): number {
  return Math.max(0, Math.min(1, g.current / g.target))
}

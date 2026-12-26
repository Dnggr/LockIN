import { addDays, addMonthsClamped, type DateStr } from './dates'

export type Unit = 'day' | 'week' | 'month' | 'year'
/**
 * How a task repeats, as stored: a plain name, an interval ("2 weeks", never 1) or weekdays ("on 1,3", Sunday is 0).
 * A LockIN that does not know a value reads it as 'none' and leaves it stored.
 */
export type Repeat = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly' | `${number} ${Unit}s` | `on ${string}`

/** `days`: the weekdays it falls on; then `n` and `unit` do not count. */
export interface Rule { n: number; unit: Unit; days: number[] | null }

const NAMES: Record<Unit, Repeat> = { day: 'daily', week: 'weekly', month: 'monthly', year: 'yearly' }
export const WEEKDAYS: Repeat = 'on 1,2,3,4,5'
export const WEEKEND: Repeat = 'on 0,6'
export const MAX_EVERY = 99

/** Null for 'none' and for anything that is not a repeat. */
export function ruleOf(repeat: unknown): Rule | null {
  if (typeof repeat !== 'string') return null
  for (const unit of ['day', 'week', 'month', 'year'] as const) if (NAMES[unit] === repeat) return { n: 1, unit, days: null }
  const every = /^([2-9]|[1-9]\d) (day|week|month|year)s$/.exec(repeat)
  if (every) return { n: Number(every[1]), unit: every[2] as Unit, days: null }
  const on = /^on ([0-6](?:,[0-6]){0,6})$/.exec(repeat)
  return on ? { n: 1, unit: 'week', days: on[1].split(',').map(Number) } : null
}

export const toRepeat = (v: unknown): Repeat => (ruleOf(v) ? (v as Repeat) : 'none')
export const everyRepeat = (n: number, unit: Unit): Repeat => (n === 1 ? NAMES[unit] : `${n} ${unit}s`)
export const daysRepeat = (days: Iterable<number>): Repeat => `on ${[...new Set(days)].sort().join(',')}`

export function dayOfWeek(d: DateStr): number {
  const [y, m, day] = d.split('-').map(Number)
  return new Date(y, m - 1, day).getDay()
}

/**
 * The day after `d` it falls on again. `wanted` is the day of month to land on (31 Jan, 28 Feb, 31 Mar);
 * it comes back when this month is too short for it.
 */
export function nextDay(d: DateStr, { n, unit, days }: Rule, wanted = Number(d.slice(8))): { date: DateStr; short: number | null } {
  if (days) {
    let date = addDays(d, 1)
    // At most a week, also for a stored date that is not one.
    for (let i = 0; i < 6 && !days.includes(dayOfWeek(date)); i++) date = addDays(date, 1)
    return { date, short: null }
  }
  if (unit === 'day' || unit === 'week') return { date: addDays(d, unit === 'day' ? n : n * 7), short: null }
  const date = addMonthsClamped(d, unit === 'month' ? n : n * 12, wanted)
  return { date, short: Number(date.slice(8)) < wanted ? wanted : null }
}

/** Monday first, as `days` in the editor. */
export const WEEK = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']] as const

/** 'Every 2 weeks', 'Every Mon, Wed', or '' without a repeat. */
export function repeatLabel(repeat: Repeat): string {
  const rule = ruleOf(repeat)
  if (!rule) return ''
  if (repeat === WEEKDAYS) return 'Every weekday'
  if (rule.days) return `Every ${WEEK.filter(([d]) => rule.days!.includes(d)).map(([, name]) => name).join(', ')}`
  return rule.n === 1 ? `Every ${rule.unit}` : `Every ${repeat}`
}

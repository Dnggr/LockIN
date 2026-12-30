import { addDays, daysBetween, type DateStr } from '../tasks/dates'
import { dayOfWeek, WEEK } from '../tasks/repeat'

/** How an event repeats. Stored as RRULE text (RFC 5545), the same text calendar files use. */
export interface Rule {
  freq: 'day' | 'week' | 'month' | 'year'
  every: number
  /** Weekly only: the weekdays, Sunday is 0. */
  days: number[] | null
  /** Monthly and yearly: the nth weekday of the month, -1 is the last. Null: the same day of the month. */
  nth: { n: number; day: number } | null
  /** The last day it may fall on. */
  until: DateStr | null
  count: number | null
  /** Which day starts a week: it decides which weeks "every 2 weeks" means. */
  wkst: number
}

export const MAX_COUNT = 999
const FREQ = { day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' } as const
const CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
const KNOWN = new Set(['FREQ', 'INTERVAL', 'BYDAY', 'BYMONTHDAY', 'BYMONTH', 'UNTIL', 'COUNT', 'WKST'])

export const newRule = (freq: Rule['freq'], patch: Partial<Rule> = {}): Rule =>
  ({ freq, every: 1, days: null, nth: null, until: null, count: null, wkst: 1, ...patch })

const compact = (d: DateStr) => d.replace(/-/g, '')

export function formatRule(r: Rule): string {
  const parts = [`FREQ=${FREQ[r.freq]}`]
  if (r.every > 1) parts.push(`INTERVAL=${r.every}`)
  if (r.freq === 'week' && r.days) parts.push(`BYDAY=${[...new Set(r.days)].sort().map((d) => CODES[d]).join(',')}`)
  if ((r.freq === 'month' || r.freq === 'year') && r.nth) parts.push(`BYDAY=${r.nth.n}${CODES[r.nth.day]}`)
  if (r.until) parts.push(`UNTIL=${compact(r.until)}`)
  else if (r.count) parts.push(`COUNT=${r.count}`)
  if (r.wkst !== 1) parts.push(`WKST=${CODES[r.wkst]}`)
  return parts.join(';')
}

/**
 * Null for what LockIN cannot show. `start`: when given, a rule that names a day of the month or a month is
 * only taken when that is the start's own, which is all that is kept.
 */
export function parseRule(text: unknown, start?: DateStr): Rule | null {
  if (typeof text !== 'string') return null
  const map = new Map<string, string>()
  for (const part of text.toUpperCase().split(';')) {
    if (part === '') continue
    const [key, value] = part.split('=')
    if (!KNOWN.has(key) || !value) return null
    map.set(key, value)
  }
  const freq = (Object.keys(FREQ) as Rule['freq'][]).find((f) => FREQ[f] === map.get('FREQ'))
  if (!freq) return null
  const whole = (key: string): number | null | false => {
    const v = map.get(key)
    if (v === undefined) return null
    return /^\d{1,5}$/.test(v) && Number(v) > 0 ? Number(v) : false
  }
  const every = whole('INTERVAL')
  const count = whole('COUNT')
  if (every === false || count === false) return null
  const u = /^(\d{4})(\d{2})(\d{2})(T\d{6}Z?)?$/.exec(map.get('UNTIL') ?? '')
  if (map.has('UNTIL') && !u) return null
  const rule = newRule(freq, {
    every: every ?? 1,
    count,
    until: u ? `${u[1]}-${u[2]}-${u[3]}` : null,
  })
  if (map.has('WKST')) {
    rule.wkst = CODES.indexOf(map.get('WKST')!)
    if (rule.wkst < 0) return null
  }

  const byDay = map.get('BYDAY')?.split(',') ?? null
  if (byDay) {
    if (freq === 'week' || (freq === 'day' && rule.every === 1)) {
      const days = byDay.map((c) => CODES.indexOf(c))
      if (days.includes(-1)) return null
      rule.freq = 'week'
      rule.days = days.sort()
    } else if ((freq === 'month' || freq === 'year') && byDay.length === 1) {
      const m = /^(-1|[1-5])([A-Z]{2})$/.exec(byDay[0])
      if (!m || CODES.indexOf(m[2]) < 0) return null
      // Yearly without a month means the nth of the year, which is something else.
      if (freq === 'year' && !map.has('BYMONTH') && start !== undefined) return null
      rule.nth = { n: Number(m[1]), day: CODES.indexOf(m[2]) }
    } else return null
  }
  const monthDay = map.get('BYMONTHDAY')
  if (monthDay !== undefined && (freq === 'day' || freq === 'week' || rule.nth || (start && Number(monthDay) !== Number(start.slice(8))))) return null
  const month = map.get('BYMONTH')
  if (month !== undefined && (freq !== 'year' || (start && Number(month) !== Number(start.slice(5, 7))))) return null
  return rule
}

const pad = (n: number) => String(n).padStart(2, '0')

/** The nth weekday of a month, or null when it has no fifth one. `month` counts from year 0. */
function nthOf(month: number, { n, day }: { n: number; day: number }): DateStr | null {
  const y = Math.floor(month / 12)
  const m = month - y * 12
  const last = new Date(y, m + 1, 0).getDate()
  let d: number
  if (n < 0) d = last - ((new Date(y, m, last).getDay() - day + 7) % 7)
  else d = 1 + ((day - new Date(y, m, 1).getDay() + 7) % 7) + (n - 1) * 7
  return d <= last ? `${String(y).padStart(4, '0')}-${pad(m + 1)}-${pad(d)}` : null
}

function sameDayOf(month: number, d: number): DateStr | null {
  const y = Math.floor(month / 12)
  const m = month - y * 12
  return d <= new Date(y, m + 1, 0).getDate() ? `${String(y).padStart(4, '0')}-${pad(m + 1)}-${pad(d)}` : null
}

/** Every day the rule gives from `start` on, in order, beginning near `near` when nothing has to be counted. */
function* days(start: DateStr, r: Rule, near: DateStr): Generator<DateStr> {
  const ahead = r.count === null && near > start ? daysBetween(start, near) : 0
  if (r.freq === 'day') {
    for (let k = Math.floor(ahead / r.every); ; k++) yield addDays(start, k * r.every)
  } else if (r.freq === 'week') {
    const from = (dayOfWeek(start) - r.wkst + 7) % 7
    const week = addDays(start, -from)
    const offsets = (r.days?.length ? r.days : [dayOfWeek(start)]).map((d) => (d - r.wkst + 7) % 7).sort((a, b) => a - b)
    for (let k = Math.floor(ahead / (7 * r.every)); ; k++) {
      for (const o of offsets) {
        const d = addDays(week, k * 7 * r.every + o)
        if (d >= start) yield d
      }
    }
  } else {
    const first = Number(start.slice(0, 4)) * 12 + Number(start.slice(5, 7)) - 1
    const step = r.every * (r.freq === 'year' ? 12 : 1)
    for (let k = Math.max(0, Math.floor(ahead / 31 / step) - 1); k < 12_000; k++) {
      const d = r.nth ? nthOf(first + k * step, r.nth) : sameDayOf(first + k * step, Number(start.slice(8)))
      if (d !== null && d >= start) yield d
    }
  }
}

/** The days it falls on from `from` to `to`, both included. */
export function ruleDates(start: DateStr, rule: Rule, from: DateStr, to: DateStr): DateStr[] {
  const out: DateStr[] = []
  const end = rule.until !== null && rule.until < to ? rule.until : to
  let n = 0
  for (const d of days(start, rule, from)) {
    if (d > end || (rule.count !== null && n >= rule.count)) break
    n++
    if (d >= from) out.push(d)
  }
  return out
}

/** The first day from `date` on that the rule falls on: "every Monday" set up on a Wednesday starts next Monday. */
export function firstDay(date: DateStr, rule: Rule): DateStr {
  for (const d of days(date, { ...rule, count: null, until: null }, date)) return d
  return date
}

/** The rule on its first day. An end before that would leave nothing at all: then it happens that once. */
export function fitRule(date: DateStr, rule: Rule): { date: DateStr; rule: Rule } {
  const first = firstDay(date, rule)
  return { date: first, rule: rule.until !== null && rule.until < first ? { ...rule, until: first } : rule }
}

/** How many times it falls before `day`. */
export const countBefore = (start: DateStr, rule: Rule, day: DateStr): number =>
  ruleDates(start, { ...rule, until: null }, start, addDays(day, -1)).length

/** Which weekday of its month: the third Tuesday. The fifth is said as the last, which every month has. */
export function nthFor(date: DateStr): { n: number; day: number } {
  const n = Math.ceil(Number(date.slice(8)) / 7)
  return { n: n > 4 ? -1 : n, day: dayOfWeek(date) }
}

/** The rule of a series that moved by `by` days, one of whose days is now `start`. */
export function shiftRule(rule: Rule, by: number, start: DateStr): Rule {
  if (by === 0) return rule
  return {
    ...rule,
    days: rule.days && rule.days.map((d) => (((d + by) % 7) + 7) % 7).sort(),
    nth: rule.nth && (rule.nth.n === -1 && addDays(start, 7).slice(0, 7) !== start.slice(0, 7) ? { n: -1, day: dayOfWeek(start) } : nthFor(start)),
    // Its weeks begin later too, or "every 2 weeks" would tear apart days that were in one week.
    wkst: rule.freq === 'week' && rule.every > 1 ? (((rule.wkst + by) % 7) + 7) % 7 : rule.wkst,
    until: rule.until && addDays(rule.until, by),
  }
}

const monthOf = (d: DateStr) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1

/**
 * Puts a series so that the occurrence on `date` lands on `target`: where each of its days goes, and where it starts.
 * Months differ in length, so there it goes by month and not by a number of days. `rule` is the new one.
 */
export function mover(rule: Rule, date: DateStr, target: DateStr): { move(d: DateStr): DateStr; start(from: DateStr): DateStr } {
  const by = daysBetween(date, target)
  if (rule.freq === 'day' || rule.freq === 'week') return { move: (d) => addDays(d, by), start: (from) => addDays(from, by) }
  const off = monthOf(target) - monthOf(date)
  const inMonth = (m: number) => (rule.nth ? nthOf(m, rule.nth) : sameDayOf(m, Number(target.slice(8))))
  return {
    move: (d) => inMonth(monthOf(d) + off) ?? addDays(d, by),
    start: (from) => {
      const step = rule.every * (rule.freq === 'year' ? 12 : 1)
      // In step with the target, which is one of its days, and not before the first one was moved to.
      const lead = monthOf(target) - (monthOf(from) + off)
      for (let m = monthOf(target) - Math.floor(lead / step) * step; m < monthOf(target); m += step) {
        const d = inMonth(m)
        if (d !== null) return d
      }
      return target
    },
  }
}

const NTH: Record<string, string> = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', 5: 'fifth', '-1': 'last' }
const DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const nthLabel = ({ n, day }: { n: number; day: number }) => `${NTH[n]} ${DAY_LONG[day]}`
const show = (d: DateStr) => {
  const [y, m, day] = d.split('-').map(Number)
  return new Date(y, m - 1, day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

/** 'Every 2 weeks on Mon, Wed until Jan 31, 2027' */
export function ruleLabel(r: Rule, start: DateStr): string {
  let out = r.every === 1 ? `Every ${r.freq}` : `Every ${r.every} ${r.freq}s`
  if (r.freq === 'week') {
    const on = r.days ?? [dayOfWeek(start)]
    if (r.every === 1 && on.join() === '1,2,3,4,5') out = 'Every weekday'
    else if (on.length === 7 && r.every === 1) out = 'Every day'
    else out += ` on ${WEEK.filter(([d]) => on.includes(d)).map(([, name]) => name).join(', ')}`
  }
  if (r.freq === 'month') out += r.nth ? ` on the ${nthLabel(r.nth)}` : ` on day ${Number(start.slice(8))}`
  if (r.freq === 'year' && r.nth) out += ` on the ${nthLabel(r.nth)}`
  if (r.until) out += ` until ${show(r.until)}`
  else if (r.count) out += `, ${r.count} time${r.count === 1 ? '' : 's'}`
  return out
}

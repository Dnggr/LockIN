// Calendar dates without time: 'YYYY-MM-DD' in the user's local calendar.
// Local Date constructors/getters only. Never toISOString, never new Date('YYYY-MM-DD') (that is UTC).
export type DateStr = string

const pad = (n: number, w = 2) => String(n).padStart(w, '0')

function parse(d: DateStr): [number, number, number] {
  const [y, m, day] = d.split('-').map(Number)
  return [y, m - 1, day]
}

function fmt(date: Date): DateStr {
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function todayStr(now: Date = new Date()): DateStr {
  return fmt(now)
}

export function addDays(d: DateStr, n: number): DateStr {
  const [y, m, day] = parse(d)
  return fmt(new Date(y, m, day + n))
}

/** `wantedDay`: the day of month to land on when the month has it (default: the day of `d`). */
export function addMonthsClamped(d: DateStr, n: number, wantedDay?: number): DateStr {
  const [y, m, own] = parse(d)
  const day = wantedDay ?? own
  const total = y * 12 + m + n
  const ny = Math.floor(total / 12)
  const nm = total - ny * 12
  const last = new Date(ny, nm + 1, 0).getDate()
  return fmt(new Date(ny, nm, Math.min(day, last)))
}

// b - a in whole days. UTC arithmetic on the numeric parts avoids DST hour shifts.
export function daysBetween(a: DateStr, b: DateStr): number {
  const [ay, am, ad] = parse(a)
  const [by, bm, bd] = parse(b)
  return Math.round((Date.UTC(by, bm, bd) - Date.UTC(ay, am, ad)) / 86_400_000)
}

function startOfWeek(d: DateStr, weekStart: 0 | 1): DateStr {
  const [y, m, day] = parse(d)
  const dow = new Date(y, m, day).getDay()
  return addDays(d, -((dow - weekStart + 7) % 7))
}

export function weekDays(d: DateStr, weekStart: 0 | 1): DateStr[] {
  const start = startOfWeek(d, weekStart)
  return Array.from({ length: 7 }, (_, i) => addDays(start, i))
}

export function monthGrid(year: number, month0: number, weekStart: 0 | 1): DateStr[][] {
  const start = startOfWeek(fmt(new Date(year, month0, 1)), weekStart)
  return Array.from({ length: 6 }, (_, w) => Array.from({ length: 7 }, (_, i) => addDays(start, w * 7 + i)))
}

import type { DateStr } from '../tasks/dates'

/** Local midnight of a day. */
export function localDate(d: DateStr): Date {
  const [y, m, day] = d.split('-').map(Number)
  return new Date(y, m - 1, day)
}
export const dateText = (d: DateStr, options: Intl.DateTimeFormatOptions): string => localDate(d).toLocaleDateString('en-US', options)
export const longDay = (d: DateStr) => dateText(d, { weekday: 'long', month: 'long', day: 'numeric' })

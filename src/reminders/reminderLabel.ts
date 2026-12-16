const pad = (n: number) => String(n).padStart(2, '0')
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Same local day as `now` → 'HH:MM' (24 h); otherwise 'MMM D HH:MM', e.g. 'Dec 17 09:00'. */
export function reminderLabel(at: number, now: number): string {
  const d = new Date(at)
  const n = new Date(now)
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  const sameDay = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate()
  return sameDay ? time : `${MONTHS[d.getMonth()]} ${d.getDate()} ${time}`
}

/** Epoch ms → a `datetime-local` value in local time. */
export function toLocalInput(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/**
 * A `datetime-local` value → local epoch ms, or null when empty or invalid. The input reports each
 * year prefix while typing (0002-…, 0020-…): only years 2000–2100 count, as for dates.
 */
export function fromLocalInput(value: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value)
  if (!m) return null
  const [y, mo, d, h, mi] = m.slice(1).map(Number)
  if (y < 2000 || y > 2100) return null
  return new Date(y, mo - 1, d, h, mi).getTime()
}

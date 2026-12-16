import * as chrono from 'chrono-node'
import { todayStr, type DateStr } from './dates'

export interface QuickParse {
  title: string
  date: DateStr | null
  /** 'HH:MM', only when the text named a time. */
  time: string | null
  /** The exact text that was read as a date or time, or null when nothing was. */
  matched: string | null
}

const MONTHS = /^(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?)\.?$/i

const none = (text: string): QuickParse => ({ title: text, date: null, time: null, matched: null })
const pad = (n: number) => String(n).padStart(2, '0')

/**
 * Reads a date and/or time out of a task title ("Pay rent friday"). Only the last mention counts.
 * Guards: a bare month word ("may", "march") is a word, not a date; a match must name a day or a time;
 * and if removing the match would leave no title, nothing is parsed. Nothing is ever dropped from the
 * title unless a date is returned (and the UI shows it).
 * "Call at 5" does parse: a lone time means the next 5:00 (forwardDate), as "Call mom at 9" does.
 */
export function quickParse(text: string, now: Date): QuickParse {
  const hits = chrono.en.casual.parse(text, now, { forwardDate: true })
  const hit = hits[hits.length - 1]
  if (!hit) return none(text)
  const matched = hit.text
  if (MONTHS.test(matched.trim())) return none(text)
  const s = hit.start
  const hasTime = s.isCertain('hour')
  if (!hasTime && !s.isCertain('day') && !s.isCertain('weekday') && !s.isCertain('month')) return none(text)
  const before = text.slice(0, hit.index)
  const after = text.slice(hit.index + matched.length)
  const title = `${before} ${after}`.replace(/\s+/g, ' ').trim().replace(/\s+(at|on|by)$/i, '').trim()
  if (title === '') return none(text)
  const d = s.date()
  return {
    title,
    date: todayStr(d),
    time: hasTime ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : null,
    matched,
  }
}

/** Estimate given to a task whose date came from quick add (Ruling P7-1). */
export const QUICK_ESTIMATE_MIN = 30

/** 'Fri, Dec 18 · 3:00 PM · 30 min' */
export function quickLabel(r: Pick<QuickParse, 'date' | 'time'>): string {
  const [y, m, d] = (r.date as string).split('-').map(Number)
  const day = new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
  let out = day
  if (r.time) {
    const [h, min] = r.time.split(':').map(Number)
    out += ` · ${h % 12 === 0 ? 12 : h % 12}:${String(min).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
  }
  return `${out} · ${QUICK_ESTIMATE_MIN} min`
}

/** Local epoch ms of a date and 'HH:MM', or null when that moment is not in the future. */
export function futureReminder(date: DateStr, time: string, nowMs: number): number | null {
  const [y, m, d] = date.split('-').map(Number)
  const [h, min] = time.split(':').map(Number)
  const at = new Date(y, m - 1, d, h, min).getTime()
  return at > nowMs ? at : null
}

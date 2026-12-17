import * as chrono from 'chrono-node'
import { daysBetween, todayStr, type DateStr } from './dates'

export interface QuickParse {
  title: string
  date: DateStr | null
  /** 'HH:MM', only when the text named a time. */
  time: string | null
  /** The exact text that was read as a date or time, or null when nothing was. */
  matched: string | null
}

const MONTHS = /^(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?)\.?$/i

const WEEKDAY_ABBR = /^(sun|mon|tue|wed|thu|fri|sat)\.?$/i
// P7-10: past dates are not task dates. P7-11 (above): a lone 3-letter weekday is a word.
const PAST = /^(last|past)\b|\bago$/i

// I1: durations ("30 minutes", "for 2 hours"), filler ("the day") and weekday ranges ("Mon-Fri") are words.
const DURATION = /^(for\s+)?\d+(\.\d+)?\s*(min|mins|minutes?|h|hr|hrs|hours?)$/i
const FILLER = /^(the|a|an|this|each|every)?\s*(day|week|month|year|night)$/i
// Q-2: "<n> day trip" is a length, not "in n days"; the reading needs "in" or "from now", which the match then includes.
const SPAN = /^(for\s+)?\d+(\.\d+)?\s*(day|week|month|year)s?$/i
// Only an "every <unit | weekday | number>" phrase is a repeat; "every attendee" is just words.
const EVERY = /\bevery\s+(other\s+)?(day|night|week|weekday|weekend|month|year|morning|afternoon|evening|\d+|(mon|tues?|wed(nes)?|thu(rs?)?|fri|sat(ur)?|sun)(day)?\b)/i
const WEEKDAY_RANGE = /^(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)[a-z]*\.?\s*(-|–|to)\s*(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)[a-z]*\.?$/i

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
  // Q-2: "every ..." is a repeat. A one-off silently replacing it is worse than no date, so leave it alone.
  if (EVERY.test(text)) return none(text)
  const hits = chrono.en.casual.parse(text, now, { forwardDate: true })
  const hit = hits[hits.length - 1]
  if (!hit) return none(text)
  const matched = hit.text
  const word = matched.trim()
  if (MONTHS.test(word) || WEEKDAY_ABBR.test(word) || PAST.test(word) || DURATION.test(word) || FILLER.test(word) || WEEKDAY_RANGE.test(word) || SPAN.test(word)) return none(text)
  const s = hit.start
  const hasTime = s.isCertain('hour')
  if (!hasTime && !s.isCertain('day') && !s.isCertain('weekday') && !s.isCertain('month')) return none(text)
  const before = text.slice(0, hit.index)
  const after = text.slice(hit.index + matched.length)
  const title = `${before} ${after}`.replace(/\s+/g, ' ').trim().replace(/(\s+(for|due|until|before|by|on|at))+$/i, '').trim()
  if (title === '') return none(text)
  let d = s.date()
  // P7-9: a bare hour 1-7 (no am/pm, no colon) means PM; 8-12 stay as written.
  const hour = s.get('hour')
  if (hasTime && !s.isCertain('meridiem') && !matched.includes(':') && hour !== null && hour >= 1 && hour <= 7) {
    const dayNamed = s.isCertain('day') || s.isCertain('weekday') || s.isCertain('month')
    const base = dayNamed ? d : now
    d = new Date(base.getFullYear(), base.getMonth(), base.getDate(), hour + 12, s.get('minute') ?? 0)
    // No day named: pick today if that PM time is still ahead, else tomorrow (same forward rule as chrono).
    if (!dayNamed && d.getTime() <= now.getTime()) d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, d.getHours(), d.getMinutes())
  }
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
export function quickLabel(r: Pick<QuickParse, 'date' | 'time'>, today: DateStr): string {
  const [y, m, d] = (r.date as string).split('-').map(Number)
  // The year shows only when it differs from this year and the date is over 6 months away.
  const far = y !== Number(today.slice(0, 4)) && daysBetween(today, r.date as string) > 183
  const day = new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(far ? { year: 'numeric' as const } : {}) })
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

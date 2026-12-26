import * as chrono from 'chrono-node'
import { addDays, daysBetween, todayStr, type DateStr } from './dates'
import type { Repeat, Task } from './taskModel'

export interface QuickParse {
  title: string
  date: DateStr | null
  /** 'HH:MM', only when the text named a time. */
  time: string | null
  /** The exact text that was read as a date or time, or null when nothing was. */
  matched: string | null
  /** From "every day", "every week", "every monday", "every month (on the 5th)". Always comes with a date. */
  repeat: Repeat
  /** From "!high", "!medium", "!low", or "!1" (high) to "!3" (low). */
  priority: Task['priority']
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

// The repeats a task can have. "every other day", "every 2 weeks" and the like are not among them and stay words.
const REPEAT = /\bevery\s+(?:(day|week)|month(?:\s+on)?(?:\s+the)?\s+(\d{1,2})(?:st|nd|rd|th)|(month)|(mon|tue|wed|thu|fri|sat|sun)(?:s|nes|rs?|ur)?(?:day)?)\b/i
// "every monday and friday", "every day except sunday", "every day until june": more than one repeat can say.
const MORE_THAN_REPEAT = /^\s*(,|&|\/|-|–|and\b|or\b|to\b)|\b(except|but|until|till|through|starting|from)\b/i
const DAY_NAMES: Record<string, string> = { mon: 'monday', tue: 'tuesday', wed: 'wednesday', thu: 'thursday', fri: 'friday', sat: 'saturday', sun: 'sunday' }

const PRIORITY = /(^|\s)!(high|medium|med|low|[123])(?=\s|$)/i
const PRIORITIES: Record<string, Task['priority']> = { high: 3, '1': 3, medium: 2, med: 2, '2': 2, low: 1, '3': 1 }

const none = (text: string): QuickParse => ({ title: text, date: null, time: null, matched: null, repeat: 'none', priority: 0 })
/** Without the words left hanging once a date is taken out of the end ("Report due"). */
const tidy = (s: string) => s.replace(/\s+/g, ' ').trim().replace(/(\s+(for|due|until|before|by|on|at))+$/i, '').trim()
const pad = (n: number) => String(n).padStart(2, '0')

/**
 * Reads a date and/or time out of a task title ("Pay rent friday"). Only the last mention counts.
 * Guards: a bare month word ("may", "march") is a word, not a date; a match must name a day or a time;
 * and if removing the match would leave no title, nothing is parsed. Nothing is ever dropped from the
 * title unless a date is returned (and the UI shows it).
 * "Call at 5" does parse: a lone time means the next 5:00 (forwardDate), as "Call mom at 9" does.
 */
export function quickParse(text: string, now: Date): QuickParse {
  const flag = PRIORITY.exec(text)
  if (!flag) return parseWhen(text, now)
  const rest = text.replace(PRIORITY, ' ').replace(/\s+/g, ' ').trim()
  if (rest === '') return none(text)
  return { ...parseWhen(rest, now), priority: PRIORITIES[flag[2].toLowerCase()] }
}

function parseWhen(text: string, now: Date): QuickParse {
  // Q-2: "every ..." is a repeat. A one-off silently replacing it is worse than no date, so what cannot repeat is left alone.
  if (EVERY.test(text)) return parseRepeat(text, now) ?? none(text)
  return parseDate(text, now)
}

function parseRepeat(text: string, now: Date): QuickParse | null {
  const m = REPEAT.exec(text)
  if (!m) return null
  const before = text.slice(0, m.index)
  const after = text.slice(m.index + m[0].length)
  if (EVERY.test(before) || EVERY.test(after) || MORE_THAN_REPEAT.test(after)) return null
  const today = todayStr(now)
  const [matched, unit, monthDay, , weekday] = m
  // The weekday stays in the text, so a time next to it is read with it.
  const rest = tidy(`${before} ${weekday ? DAY_NAMES[weekday.toLowerCase()] : ''} ${after}`)
  if (rest === '') return null
  const found = parseDate(rest, now)
  let { title, date } = found
  if (weekday && date === null) return null
  if (monthDay) {
    date = nextMonthDay(now, Number(monthDay))
    if (date === null) return null
  }
  date ??= today
  // The first one must still be ahead: on a Monday at noon, "every monday 9am" starts next week.
  if (weekday && found.time && date === today && futureReminder(date, found.time, now.getTime()) === null) date = addDays(date, 7)
  const repeat: Repeat = unit?.toLowerCase() === 'day' ? 'daily' : unit || weekday ? 'weekly' : 'monthly'
  return { ...found, title, date, matched, repeat }
}

/** The next day with this number, today included. Months without it are passed over: repeating moves it earlier in those. */
function nextMonthDay(now: Date, day: number): DateStr | null {
  if (day < 1 || day > 31) return null
  for (let i = day < now.getDate() ? 1 : 0; ; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, day)
    if (d.getDate() === day) return todayStr(d)
  }
}

function parseDate(text: string, now: Date): QuickParse {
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
  const title = tidy(`${before} ${after}`)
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
    ...none(title),
    date: todayStr(d),
    time: hasTime ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : null,
    matched,
  }
}

/** Estimate given to a task whose date came from quick add (Ruling P7-1). */
export const QUICK_ESTIMATE_MIN = 30

const PRIORITY_LABELS = ['', 'Low priority', 'Medium priority', 'High priority']
const REPEAT_LABELS: Record<Repeat, string> = { none: '', daily: 'Every day', weekly: 'Every week', monthly: 'Every month' }

/** 'Fri, Dec 18 · 3:00 PM · Every week · 30 min · High priority' */
export function quickLabel(r: Omit<QuickParse, 'title' | 'matched'>, today: DateStr): string {
  return [r.date && dateLabel(r.date, r.time, today), REPEAT_LABELS[r.repeat], r.date && `${QUICK_ESTIMATE_MIN} min`, PRIORITY_LABELS[r.priority]].filter(Boolean).join(' · ')
}

function dateLabel(date: DateStr, time: string | null, today: DateStr): string {
  const [y, m, d] = date.split('-').map(Number)
  // The year shows only when it differs from this year and the date is over 6 months away.
  const far = y !== Number(today.slice(0, 4)) && daysBetween(today, date) > 183
  const day = new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(far ? { year: 'numeric' as const } : {}) })
  let out = day
  if (time) {
    const [h, min] = time.split(':').map(Number)
    out += ` · ${h % 12 === 0 ? 12 : h % 12}:${String(min).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
  }
  return out
}

/** Local epoch ms of a date and 'HH:MM', or null when that moment is not in the future. */
export function futureReminder(date: DateStr, time: string, nowMs: number): number | null {
  const [y, m, d] = date.split('-').map(Number)
  const [h, min] = time.split(':').map(Number)
  const at = new Date(y, m - 1, d, h, min).getTime()
  return at > nowMs ? at : null
}

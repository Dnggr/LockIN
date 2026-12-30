import * as chrono from 'chrono-node'
import { daysBetween, todayStr, type DateStr } from '../tasks/dates'
import { quickParse } from '../tasks/quickParse'
import { ruleOf } from '../tasks/repeat'
import { DAY_MIN, type EventFields } from './eventModel'
import { formatRule, newRule, parseRule, ruleLabel } from './rrule'
import { CLICK_MIN } from './drag'
import { rangeLabel } from './items'

export type Parsed = Pick<EventFields, 'title' | 'place' | 'date' | 'time' | 'minutes' | 'days' | 'rrule'>

const FOR = /\s+for\s+(\d{1,3}(?:\.\d+)?)\s*(h|hrs?|hours?|m|mins?|minutes?)\b/i
/** "at Room 204", "@ the gym". A small letter after "at" is more often a phrase: "look at notes". */
const PLACE = /^(.+?)\s+(?:at\s+(?=[A-Z])|@\s*)(.+)$/

/** "Lunch with Ana friday 12-1pm" as an event, or null when no day or time was found. */
export function parseEvent(text: string, now: Date): Parsed | null {
  let typed = text.trim()
  let minutes: number | null = null
  const f = FOR.exec(typed)
  if (f) {
    minutes = Math.round(Number(f[1]) * (f[2].toLowerCase().startsWith('h') ? 60 : 1))
    typed = typed.replace(FOR, '').trim()
  }
  const found = quickParse(typed, now)
  if (found.date === null) return null

  let days = 1
  const hits = chrono.en.casual.parse(typed, now, { forwardDate: true }).filter((h) => h.end)
  const hit = hits[hits.length - 1]
  if (hit?.end) {
    if (found.time !== null && hit.end.isCertain('hour')) {
      let long = Math.round((hit.end.date().getTime() - hit.start.date().getTime()) / 60_000)
      // "11-1": the end is on the other half of the clock.
      while (long <= 0) long += DAY_MIN / 2
      minutes ??= long
    } else if (found.time === null) days = Math.max(1, daysBetween(todayStr(hit.start.date()), todayStr(hit.end.date())) + 1)
  }

  const rule = ruleOf(found.repeat)
  const at = PLACE.exec(found.title)
  return {
    title: at ? at[1] : found.title,
    place: at ? at[2] : '',
    date: found.date,
    time: found.time,
    minutes: Math.max(1, minutes ?? CLICK_MIN),
    days,
    rrule: rule && formatRule(newRule(rule.unit, { every: rule.n, days: rule.days })),
  }
}

/** 'Fri, Dec 18, 12:00 PM to 1:00 PM, every week on Fri, at Cafe' */
export function parsedLabel(p: Parsed): string {
  const show = (d: DateStr) => {
    const [y, m, day] = d.split('-').map(Number)
    return new Date(y, m - 1, day).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
  }
  const parts = [show(p.date), p.time === null ? (p.days > 1 ? `${p.days} days` : 'all day') : rangeLabel(Number(p.time.slice(0, 2)) * 60 + Number(p.time.slice(3)), p.minutes)]
  const rule = parseRule(p.rrule)
  if (rule) parts.push(ruleLabel(rule, p.date).replace(/^E/, 'e'))
  if (p.place) parts.push(`at ${p.place}`)
  return parts.join(', ')
}

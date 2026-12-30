import { addDays, daysBetween, todayStr, type DateStr } from '../tasks/dates'
import type { Write } from './eventEdits'
import { localMs, MAX_REMINDERS, toMin, type CalEvent } from './eventModel'
import { firstDay, formatRule, parseRule, shiftRule } from './rrule'

/** Calendar files (.ics, RFC 5545), which Google Calendar, Outlook and Apple Calendar read and write. */

const MAX_REMIND_MIN = 28 * 1440
const p2 = (n: number) => String(n).padStart(2, '0')

interface Prop { name: string; params: Record<string, string>; value: string }
interface Block { name: string; props: Prop[]; blocks: Block[] }

function readProp(line: string): Prop | null {
  // The first colon outside quotes ends the name and its parameters.
  const m = /^((?:[^":]|"[^"]*")*):(.*)$/s.exec(line)
  if (!m) return null
  const [name, ...params] = m[1].match(/(?:[^";]|"[^"]*")+/g) ?? []
  if (!name) return null
  return {
    name: name.toUpperCase(),
    params: Object.fromEntries(params.map((p) => { const [k, ...v] = p.split('='); return [k.toUpperCase(), v.join('=').replace(/^"|"$/g, '')] })),
    value: m[2],
  }
}

function readBlocks(text: string): Block {
  const top: Block = { name: '', props: [], blocks: [] }
  const stack = [top]
  for (const line of text.replace(/^\uFEFF/, '').replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    const prop = readProp(line)
    if (!prop) continue
    if (prop.name === 'BEGIN') {
      const block: Block = { name: prop.value.trim().toUpperCase(), props: [], blocks: [] }
      stack[stack.length - 1].blocks.push(block)
      stack.push(block)
    } else if (prop.name === 'END') {
      if (stack.length > 1) stack.pop()
    } else stack[stack.length - 1].props.push(prop)
  }
  return top
}

const unescape = (s: string) => s.replace(/\\([nN,;\\])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c))
/** Google writes notes as HTML. Only the text is kept. */
const plain = (s: string) =>
  /<\/?[a-z][^>]*>/i.test(s)
    ? s.replace(/<(br|\/p|\/div|\/li)\b[^>]*>/gi, '\n').replace(/<\/?[a-z][^>]*>/gi, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim()
    : s

/** Outlook's names for zones that change their clock. The file's own table is used for the others. */
const WINDOWS_ZONES: Record<string, string> = {
  'Eastern Standard Time': 'America/New_York', 'Central Standard Time': 'America/Chicago', 'Mountain Standard Time': 'America/Denver', 'Pacific Standard Time': 'America/Los_Angeles',
  'Alaskan Standard Time': 'America/Anchorage', 'Atlantic Standard Time': 'America/Halifax', 'Newfoundland Standard Time': 'America/St_Johns', 'Pacific SA Standard Time': 'America/Santiago',
  'GMT Standard Time': 'Europe/London', 'W. Europe Standard Time': 'Europe/Berlin', 'Romance Standard Time': 'Europe/Paris', 'Central Europe Standard Time': 'Europe/Budapest',
  'Central European Standard Time': 'Europe/Warsaw', 'E. Europe Standard Time': 'Europe/Chisinau', 'GTB Standard Time': 'Europe/Bucharest', 'FLE Standard Time': 'Europe/Kiev',
  'Israel Standard Time': 'Asia/Jerusalem', 'Egypt Standard Time': 'Africa/Cairo', 'AUS Eastern Standard Time': 'Australia/Sydney', 'Tasmania Standard Time': 'Australia/Hobart',
  'Cen. Australia Standard Time': 'Australia/Adelaide', 'New Zealand Standard Time': 'Pacific/Auckland',
}

/** Minutes a time zone is ahead of UTC at a moment, or null for a name this system does not know. */
function zoneOffset(zone: string, utc: number): number | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: WINDOWS_ZONES[zone] ?? zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(utc)
    const n = (type: string) => Number(parts.find((p) => p.type === type)!.value)
    return Math.round((Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second')) - Math.floor(utc / 1000) * 1000) / 60_000)
  } catch {
    return null
  }
}

/** Zones of the file that never change their clock, for names only the program that wrote it knows ("Singapore Standard Time"). */
function fixedZones(cal: Block): Map<string, number> {
  const out = new Map<string, number>()
  for (const z of cal.blocks.filter((b) => b.name === 'VTIMEZONE')) {
    const id = z.props.find((p) => p.name === 'TZID')?.value
    const offsets = new Set(z.blocks.flatMap((b) => b.props.filter((p) => p.name === 'TZOFFSETTO').map((p) => p.value.trim())))
    const m = offsets.size === 1 ? /^([+-])(\d{2})(\d{2})/.exec([...offsets][0]) : null
    if (id && m) out.set(id, (Number(m[2]) * 60 + Number(m[3])) * (m[1] === '-' ? -1 : 1))
  }
  return out
}

/** `raw`: the date as the file writes it, which its repeat rule is about. `ms` is null for all day. */
interface Moment { date: DateStr; time: string | null; ms: number | null; raw: DateStr }

function readMoment(value: string, zone: string | undefined, fixed: Map<string, number>): Moment | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim())
  if (!m) return null
  const raw = `${m[1]}-${m[2]}-${m[3]}`
  if (addDays(raw, 0) !== raw) return null
  if (m[4] === undefined) return { date: raw, time: null, ms: null, raw }
  const wall = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]))
  let utc: number | null = m[7] ? wall : null
  if (utc === null && zone) {
    const guess = zoneOffset(zone, wall)
    // Asked again at the moment itself: the clocks may change in between.
    if (guess !== null) utc = wall - (zoneOffset(zone, wall - guess * 60_000) ?? guess) * 60_000
    else if (fixed.has(zone)) utc = wall - fixed.get(zone)! * 60_000
  }
  const ms = utc ?? localMs(raw, Number(m[4]) * 60 + Number(m[5]))
  const d = new Date(ms)
  return { date: todayStr(d), time: `${p2(d.getHours())}:${p2(d.getMinutes())}`, ms, raw }
}

/** Minutes of 'P1D', 'PT1H30M', '-P1W'. */
function readDuration(value: string | undefined): number | null {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/.exec(value?.trim() ?? '')
  if (!m) return null
  const [w, d, h, min] = m.slice(2).map((x) => Number(x ?? 0))
  return (((w * 7 + d) * 24 + h) * 60 + min) * (m[1] === '-' ? -1 : 1)
}

/** A stable id from the event's own, so importing a file again finds what is there. */
function idOf(uid: string): string {
  const own = /^([\w-]+)@lockin$/.exec(uid)
  if (own) return own[1]
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (const c of new TextEncoder().encode(uid)) {
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0')
  return `ics_${hex(a)}${hex(b)}`
}

export type FileEvent = Omit<CalEvent, 'updatedAt' | 'calendarId'>
export interface IcsFile {
  /** The calendar's own name, or null. */
  name: string | null
  events: FileEvent[]
  /** Repeats in a way LockIN cannot show: only the first time is here. */
  simplified: number
  /** No date that can be read. */
  skipped: number
}

/** Null when the text is not a calendar file. One odd event never stops the others. */
export function parseIcs(text: string): IcsFile | null {
  const cals = readBlocks(text).blocks.filter((b) => b.name === 'VCALENDAR')
  if (cals.length === 0) return null
  const out: IcsFile = { name: null, events: [], simplified: 0, skipped: 0 }
  const byId = new Map<string, FileEvent>()
  const changed: { event: FileEvent; series: string; day: DateStr; cancelled: boolean }[] = []

  for (const cal of cals) {
    const name = cal.props.find((p) => p.name === 'X-WR-CALNAME')?.value
    out.name ??= name ? unescape(name).trim() || null : null
    const fixed = fixedZones(cal)
    for (const block of cal.blocks.filter((b) => b.name === 'VEVENT')) {
      const get = (n: string) => block.props.find((p) => p.name === n)
      const moment = (p: Prop | undefined) => (p ? readMoment(p.value, p.params.TZID, fixed) : null)
      const start = moment(get('DTSTART'))
      if (!start) {
        out.skipped++
        continue
      }
      const end = moment(get('DTEND'))
      const long = readDuration(get('DURATION')?.value)
      const text2 = (n: string) => plain(unescape(get(n)?.value ?? '')).slice(0, 20_000)
      const uid = get('UID')?.value.trim() || `${text2('SUMMARY')}|${get('DTSTART')!.value}`
      const cancelled = get('STATUS')?.value.trim().toUpperCase() === 'CANCELLED'
      const event: FileEvent = {
        id: idOf(uid),
        title: text2('SUMMARY').replace(/\s+/g, ' ').trim(),
        notes: text2('DESCRIPTION'),
        place: text2('LOCATION').replace(/\s+/g, ' ').trim(),
        color: null,
        date: start.date,
        time: start.time,
        minutes: start.ms === null ? 60 : Math.max(15, end?.ms != null ? Math.round((end.ms - start.ms) / 60_000) : long ?? 60),
        days: start.time !== null ? 1 : Math.max(1, end ? daysBetween(start.date, end.date) : Math.round((long ?? 1440) / 1440)),
        rrule: null,
        reminders: [...new Set(block.blocks.filter((b) => b.name === 'VALARM').flatMap((b) => {
          const t = b.props.find((p) => p.name === 'TRIGGER')
          const min = t && t.params.RELATED !== 'END' ? readDuration(t.value) : null
          return min === null || -min > MAX_REMIND_MIN || min > 1440 ? [] : [-min]
        }))].slice(0, MAX_REMINDERS),
        skips: {},
        seriesId: null,
        seriesDay: null,
        deletedAt: null,
      }

      const original = moment(get('RECURRENCE-ID'))
      if (original) {
        changed.push({ event, series: event.id, day: original.date, cancelled })
        continue
      }
      if (cancelled) continue

      const rruleText = get('RRULE')?.value.trim()
      if (rruleText) {
        const rule = parseRule(rruleText, start.raw)
        if (rule && !get('RDATE')) {
          const until = /UNTIL=([^;]+)/i.exec(rruleText)
          const last = until ? readMoment(until[1], undefined, fixed) : null
          // In the time of this device. A moment before the event's own time leaves that day out.
          const lastDay = last && (last.time !== null && start.time !== null && toMin(last.time) < toMin(start.time) ? addDays(last.date, -1) : last.date)
          // The zone puts it on another day here: its weekdays move along.
          const here = { ...shiftRule({ ...rule, until: null }, daysBetween(start.raw, start.date), start.date), until: lastDay }
          event.date = firstDay(start.date, here)
          event.rrule = formatRule(here)
          for (const p of block.props.filter((x) => x.name === 'EXDATE')) {
            for (const v of p.value.split(',')) {
              const d = readMoment(v, p.params.TZID, fixed)
              if (d) event.skips[d.date] = true
            }
          }
        } else out.simplified++
      }
      byId.set(event.id, event)
    }
  }
  for (const { event, series, day, cancelled } of changed) {
    const id = `${series}_${day}`
    const parent = byId.get(series)
    if (parent?.rrule) parent.skips[day] = true
    // Its series came in as one event: that one is this day already.
    else if (parent?.date === day) byId.delete(series)
    if (!cancelled) byId.set(id, { ...event, id, seriesId: parent?.rrule ? series : null, seriesDay: parent?.rrule ? day : null })
  }
  out.events = [...byId.values()]
  return out
}

/**
 * What to write for the events that are not there yet. `known`: every id in the calendar, Trash included. A day changed
 * since the last import comes in on its own, and is left out of the series that is already here.
 */
export function importWrites(events: FileEvent[], calendarId: string, known: ReadonlySet<string>): Write[] {
  return events.filter((e) => !known.has(e.id)).flatMap(({ id, ...rest }): Write[] => [
    { id, set: { ...rest, calendarId, undoTrashed: false }, whole: true },
    ...(rest.seriesId && rest.seriesDay && known.has(rest.seriesId) ? [{ id: rest.seriesId, skip: { [rest.seriesDay]: true } }] : []),
  ])
}

const escape = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;')
const compact = (d: DateStr) => d.replace(/-/g, '')
function utcText(ms: number): string {
  const d = new Date(ms)
  return `${d.getUTCFullYear()}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}T${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}${p2(d.getUTCSeconds())}Z`
}

/** At most 75 bytes a line, never inside a letter. */
function fold(line: string): string {
  const enc = new TextEncoder()
  let out = ''
  let size = 0
  for (const c of line) {
    const n = enc.encode(c).length
    if (size + n > 74) {
      out += '\r\n '
      size = 1
    }
    out += c
    size += n
  }
  return out
}

const duration = (min: number) => `${min > 0 ? '-' : ''}PT${Math.abs(min)}M`

export function toIcs(events: CalEvent[], name: string, zone = Intl.DateTimeFormat().resolvedOptions().timeZone): string {
  const live = events.filter((e) => e.deletedAt === null)
  const series = new Map(live.filter((e) => parseRule(e.rrule)).map((e) => [e.id, e]))
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//LockIN//Calendar//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${escape(name)}`, `X-WR-TIMEZONE:${zone}`]
  const local = (date: DateStr, time: string) => `;TZID=${zone}:${compact(date)}T${time.replace(':', '')}00`
  for (const e of live) {
    const rule = parseRule(e.rrule)
    const parent = e.seriesId && e.seriesDay ? series.get(e.seriesId) : undefined
    const stamp = (date: DateStr, time: string | null, inZone: boolean) =>
      time === null ? `;VALUE=DATE:${compact(date)}` : inZone ? local(date, time) : `:${utcText(localMs(date, toMin(time)))}`
    lines.push('BEGIN:VEVENT', `UID:${parent ? parent.id : e.id}@lockin`, `DTSTAMP:${utcText(e.updatedAt)}`, `DTSTART${stamp(e.date, e.time, rule !== null)}`)
    if (e.time === null) lines.push(`DTEND;VALUE=DATE:${compact(addDays(e.date, e.days))}`)
    else lines.push(`DURATION:PT${e.minutes}M`)
    if (parent) lines.push(`RECURRENCE-ID${stamp(e.seriesDay!, parent.time, true)}`)
    if (rule) {
      let text = formatRule(rule)
      if (rule.freq === 'year' && rule.nth) text += `;BYMONTH=${Number(e.date.slice(5, 7))}`
      // With a time, the end has to be a moment in UTC.
      if (rule.until && e.time !== null) text = text.replace(/UNTIL=\d+/, `UNTIL=${utcText(localMs(rule.until, 1439))}`)
      lines.push(`RRULE:${text}`)
      const own = new Set(live.filter((x) => x.seriesId === e.id).map((x) => x.seriesDay))
      for (const d of Object.keys(e.skips).sort()) if (!own.has(d)) lines.push(`EXDATE${stamp(d, e.time, true)}`)
    }
    lines.push(`SUMMARY:${escape(e.title)}`)
    if (e.notes) lines.push(`DESCRIPTION:${escape(e.notes)}`)
    if (e.place) lines.push(`LOCATION:${escape(e.place)}`)
    for (const r of e.reminders) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escape(e.title || 'Reminder')}`, `TRIGGER:${duration(r)}`, 'END:VALARM')
    lines.push('END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}

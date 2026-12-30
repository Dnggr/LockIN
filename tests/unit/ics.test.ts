import { describe, expect, it } from 'vitest'
import { occurrences, type CalEvent } from '../../src/calendar/eventModel'
import { importWrites, parseIcs, toIcs } from '../../src/calendar/ics'
import { calEvent } from './calEvent'

const file = (...events: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'X-WR-CALNAME:Class\\, 1st year', ...events, 'END:VCALENDAR'].join('\r\n')
const vevent = (...lines: string[]) => ['BEGIN:VEVENT', 'UID:a@google.com', ...lines, 'END:VEVENT'].join('\r\n')
const one = (...lines: string[]) => parseIcs(file(vevent(...lines)))!.events[0]
const local = (utc: number) => { const d = new Date(utc); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }

describe('parseIcs', () => {
  it('reads folded lines, escaped text, HTML notes, reminders and the name', () => {
    const got = parseIcs(file(vevent('DTSTART:20261216T090000', 'DTEND:20261216T103000', 'SUMMARY:Long tit', ' le\\, really', 'DESCRIPTION:<b>Bring</b><br>paper &amp\\; pen', 'LOCATION:Room 2', 'BEGIN:VALARM', 'TRIGGER:-PT30M', 'END:VALARM', 'BEGIN:VALARM', 'TRIGGER:-P1D', 'END:VALARM')))!
    expect(got.name).toBe('Class, 1st year')
    expect(got.events).toMatchObject([{ title: 'Long title, really', notes: 'Bring\npaper & pen', place: 'Room 2', date: '2026-12-16', time: '09:00', minutes: 90, reminders: [30, 1440] }])
  })
  it('turns UTC and time zones into the time here', () => {
    expect(one('DTSTART:20261216T010000Z', 'DURATION:PT45M')).toMatchObject({ time: local(Date.UTC(2026, 11, 16, 1)), minutes: 45 })
    expect(one('DTSTART;TZID=America/New_York:20260716T090000').time).toBe(local(Date.UTC(2026, 6, 16, 13)))
    expect(one('DTSTART;TZID="Nowhere: zone":20260716T090000').time).toBe('09:00')
    const zone = 'BEGIN:VTIMEZONE\r\nTZID:Singapore Standard Time\r\nBEGIN:STANDARD\r\nTZOFFSETFROM:+0800\r\nTZOFFSETTO:+0800\r\nEND:STANDARD\r\nEND:VTIMEZONE'
    expect(parseIcs(file(zone, vevent('DTSTART;TZID=Singapore Standard Time:20260716T090000')))!.events[0].time).toBe(local(Date.UTC(2026, 6, 16, 1)))
  })
  it('all day: the end is the day after', () => {
    expect(one('DTSTART;VALUE=DATE:20261224', 'DTEND;VALUE=DATE:20261227')).toMatchObject({ time: null, days: 3 })
    expect(one('DTSTART;VALUE=DATE:20261224')).toMatchObject({ days: 1 })
  })
  it('a series that falls on another day here keeps falling on the right ones', () => {
    // 11 PM and 1 AM UTC: one of them is on another day here, unless this machine is on UTC.
    for (const h of [1, 23]) {
      const e = one(`DTSTART:20261215T${String(h).padStart(2, '0')}0000Z`, 'RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=3')
      const want = [0, 7, 14].map((d) => new Date(Date.UTC(2026, 11, 15 + d, h)).getDate())
      expect(occurrences({ ...e, calendarId: '', updatedAt: 0 }, '2026-12-01', '2027-01-31').map((o) => Number(o.date.slice(8)))).toEqual(want)
    }
  })
  it('left out days, a changed one and a cancelled one', () => {
    const got = parseIcs(file(
      vevent('DTSTART:20261214T090000', 'RRULE:FREQ=DAILY;UNTIL=20261219T080000', 'EXDATE:20261215T090000', 'SUMMARY:Class'),
      vevent('DTSTART:20261216T130000', 'RECURRENCE-ID:20261216T090000', 'SUMMARY:Exam'),
      vevent('DTSTART:20261217T090000', 'RECURRENCE-ID:20261217T090000', 'STATUS:CANCELLED'),
    ))!
    const all = got.events.flatMap((e) => occurrences({ ...e, calendarId: '', updatedAt: 0 }, '2026-12-01', '2026-12-31')).map((o) => `${o.date} ${o.event.time} ${o.event.title}`).sort()
    expect(all).toEqual(['2026-12-14 09:00 Class', '2026-12-16 13:00 Exam', '2026-12-18 09:00 Class'])
  })
  it('an odd rule or a broken event does not stop the rest', () => {
    const got = parseIcs(file(
      vevent('DTSTART:20261214T090000', 'RRULE:FREQ=MONTHLY;BYDAY=MO,TU;BYSETPOS=1', 'SUMMARY:Odd'),
      'BEGIN:VEVENT\r\nUID:b\r\nDTSTART:never\r\nEND:VEVENT',
      'BEGIN:VEVENT\r\nUID:c\r\nDTSTART:20261216T090000\r\nSUMMARY:Fine\r\nEND:VEVENT',
    ))!
    expect(got.events.map((e) => [e.title, e.rrule])).toEqual([['Odd', null], ['Fine', null]])
    expect(got).toMatchObject({ simplified: 1, skipped: 1 })
  })
  it('is null for anything else', () => {
    expect(parseIcs('hello')).toBeNull()
    expect(parseIcs('')).toBeNull()
  })
  it('knows the zone names of Outlook', () => {
    expect(one('DTSTART;TZID=Eastern Standard Time:20260716T090000').time).toBe(local(Date.UTC(2026, 6, 16, 13)))
  })
  it('a day changed since the last import comes in once, not next to the old one', () => {
    const old = parseIcs(file(vevent('DTSTART:20261214T090000', 'RRULE:FREQ=DAILY')))!.events
    const now = parseIcs(file(vevent('DTSTART:20261214T090000', 'RRULE:FREQ=DAILY'), vevent('DTSTART:20261216T130000', 'RECURRENCE-ID:20261216T090000')))!.events
    expect(importWrites(now, 'school', new Set(old.map((e) => e.id)))).toMatchObject([{ whole: true, set: { seriesDay: '2026-12-16' } }, { id: old[0].id, skip: { '2026-12-16': true } }])
  })
  it('the same file again adds nothing', () => {
    const { events } = parseIcs(file(vevent('DTSTART:20261216T090000')))!
    expect(importWrites(events, 'school', new Set())).toHaveLength(1)
    expect(importWrites(parseIcs(file(vevent('DTSTART:20261216T090000')))!.events, 'school', new Set(events.map((e) => e.id)))).toEqual([])
  })
})

it('what LockIN writes, it reads back the same', () => {
  const mine: CalEvent[] = [
    calEvent({ id: 'a1', title: 'Ünï, "q"; back\\slash ' + 'long '.repeat(30).trim(), notes: 'two\nlines', place: 'Room 2, left', reminders: [30, 0] }),
    calEvent({ id: 'a2', time: null, days: 3, reminders: [-540] }),
    calEvent({ id: 'a3', date: '2026-12-15', time: '23:30', rrule: 'FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20270131', skips: { '2026-12-17': true, '2026-12-22': true } }),
    calEvent({ id: 'a3_2026-12-22', title: 'Exam', date: '2026-12-23', time: '08:00', seriesId: 'a3', seriesDay: '2026-12-22' }),
    calEvent({ id: 'a4', date: '2026-11-26', time: null, rrule: 'FREQ=YEARLY;BYDAY=4TH' }),
    calEvent({ id: 'a5', date: '2026-12-31', rrule: 'FREQ=MONTHLY;COUNT=4' }),
  ]
  const text = toIcs([...mine, calEvent({ id: 'gone', deletedAt: 1 })], 'School')
  for (const line of text.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75)
  const back = parseIcs(text)!
  expect(back).toMatchObject({ name: 'School', simplified: 0, skipped: 0 })
  const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1)
  expect(back.events.sort(byId)).toEqual(mine.map(({ calendarId: _c, updatedAt: _u, ...e }) => e).sort(byId))
})

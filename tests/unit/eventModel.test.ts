import { expect, it } from 'vitest'
import { COLOR_IDS, COLORS } from '../../src/calendar/colors'
import { atMinute, lastDay, occurrences, reminderTimes } from '../../src/calendar/eventModel'
import { calEvent } from './calEvent'

it('an event over midnight touches both days, one that ends at midnight only the first', () => {
  const party = calEvent({ date: '2026-12-31', time: '22:00', minutes: 240 })
  expect(lastDay(party)).toBe('2027-01-01')
  expect(occurrences(party, '2027-01-01', '2027-01-01')).toHaveLength(1)
  expect(lastDay({ ...party, minutes: 120 })).toBe('2026-12-31')
  expect(occurrences({ ...party, minutes: 120 }, '2027-01-01', '2027-01-01')).toEqual([])
})
it('a repeating event over several days shows when only its end is in view', () => {
  const trip = calEvent({ date: '2026-12-04', time: null, days: 3, rrule: 'FREQ=WEEKLY;BYDAY=FR' })
  expect(occurrences(trip, '2026-12-13', '2026-12-14').map((o) => o.date)).toEqual(['2026-12-11'])
})
it('leaves out skipped days, and everything of a trashed event', () => {
  const e = calEvent({ date: '2026-12-14', rrule: 'FREQ=DAILY', skips: { '2026-12-15': true } })
  expect(occurrences(e, '2026-12-14', '2026-12-16').map((o) => o.date)).toEqual(['2026-12-14', '2026-12-16'])
  expect(occurrences({ ...e, deletedAt: 1 }, '2026-12-14', '2026-12-16')).toEqual([])
})
it('atMinute goes over and under midnight', () => {
  expect(atMinute('2026-12-31', 1500)).toEqual({ date: '2027-01-01', min: 60 })
  expect(atMinute('2027-01-01', -30)).toEqual({ date: '2026-12-31', min: 1410 })
})
it('reminders ring before the start, and for an all-day event from its midnight', () => {
  const at = (...a: [number, number, number, number, number]) => new Date(...a).getTime()
  expect(reminderTimes(calEvent({ date: '2026-12-16', time: '09:00', reminders: [30, 1440] }), '2026-12-16', '2026-12-16').map((r) => r.at)).toEqual([at(2026, 11, 15, 9, 0), at(2026, 11, 16, 8, 30)])
  expect(reminderTimes(calEvent({ date: '2026-12-16', time: null, reminders: [-540] }), '2026-12-16', '2026-12-16')[0].at).toBe(at(2026, 11, 16, 9, 0))
})
it('white text is readable on every event color', () => {
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  for (const id of COLOR_IDS) expect(1.05 / (lum(COLORS[id].hex) + 0.05), id).toBeGreaterThanOrEqual(4.5)
})

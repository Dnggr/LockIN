import { expect, it } from 'vitest'
import { parsedLabel, parseEvent } from '../../src/calendar/parseEvent'

// A Wednesday, noon.
const now = new Date(2026, 11, 16, 12)
const p = (text: string) => parseEvent(text, now)

it.each([
  ['Lunch with Ana friday 12-1pm', { title: 'Lunch with Ana', date: '2026-12-18', time: '12:00', minutes: 60 }],
  ['Exam jan 8 9am at Room 204', { title: 'Exam', place: 'Room 204', date: '2027-01-08', time: '09:00' }],
  ["Dinner at Luigi's tomorrow 7pm for 2 hours", { title: 'Dinner', place: "Luigi's", date: '2026-12-17', time: '19:00', minutes: 120 }],
  ['Gym every monday 6pm-7:30pm', { title: 'Gym', date: '2026-12-21', time: '18:00', minutes: 90, rrule: 'FREQ=WEEKLY' }],
  ['Standup every weekday 9am for 15 min', { title: 'Standup', time: '09:00', minutes: 15, rrule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR' }],
  ['Trip january 5-8', { title: 'Trip', date: '2027-01-05', time: null, days: 4 }],
  ['Holiday dec 25', { title: 'Holiday', date: '2026-12-25', time: null, days: 1 }],
  ['Study tomorrow 3-5pm', { title: 'Study', time: '15:00', minutes: 120 }],
  ['Study tomorrow 3-5', { title: 'Study 3-5', time: null }],
  ['Look at notes tomorrow', { title: 'Look at notes', place: '', time: null }],
])('%s', (text, want) => {
  expect(p(text)).toMatchObject(want)
})
it('without a day or time it is not an event yet', () => {
  expect(p('Buy milk')).toBeNull()
  expect(p('')).toBeNull()
})
it('says what it understood', () => {
  expect(parsedLabel(p('Gym every monday 6pm-7:30pm at Fit Hub')!)).toBe('Mon, Dec 21, 6:00 PM to 7:30 PM, every week on Mon, at Fit Hub')
  expect(parsedLabel(p('Trip january 5-8')!)).toBe('Tue, Jan 5, 4 days')
})

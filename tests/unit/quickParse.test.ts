import { describe, expect, it } from 'vitest'
import { quickParse } from '../../src/tasks/quickParse'

// Wed 2026-12-16 10:00 local
const now = new Date(2026, 11, 16, 10, 0, 0)
const p = (s: string) => quickParse(s, now)

describe('quickParse', () => {
  it.each([
    ['Pay rent friday', 'Pay rent', '2026-12-18', null],
    ['Email Sam tomorrow 3pm', 'Email Sam', '2026-12-17', '15:00'],
    ['Call mom at 9', 'Call mom', '2026-12-17', '09:00'],
    ['Submit DTR dec 20', 'Submit DTR', '2026-12-20', null],
    ['Meeting next monday 14:30', 'Meeting', '2026-12-21', '14:30'],
    ['Call at 5', 'Call', '2026-12-16', '17:00'],
    ['Task 2 at 3', 'Task 2', '2026-12-16', '15:00'],
    ['Call at 8', 'Call', '2026-12-17', '08:00'],
    ['Call at 12', 'Call', '2026-12-16', '12:00'],
    ['Call at 5:30', 'Call', '2026-12-17', '05:30'],
    ['Call tomorrow at 5pm', 'Call', '2026-12-17', '17:00'],
    ['Call fri 3pm', 'Call', '2026-12-18', '15:00'],
    ['Pay friday rent', 'Pay rent', '2026-12-18', null],
    ['Prepare slides for Jan 5', 'Prepare slides', '2027-01-05', null],
    ['Book flight for March 3', 'Book flight', '2027-03-03', null],
    ['Email every attendee tomorrow 3pm', 'Email every attendee', '2026-12-17', '15:00'],
    ['Report due friday', 'Report', '2026-12-18', null],
    ['Finish until friday', 'Finish', '2026-12-18', null],
    ['Submit before dec 20', 'Submit', '2026-12-20', null],
    ['Submit due on dec 20', 'Submit', '2026-12-20', null],
  ])('%s', (input, title, date, time) => {
    const r = p(input)
    expect({ title: r.title, date: r.date, time: r.time }).toEqual({ title, date, time })
    expect(r.matched).not.toBeNull()
  })

  it.each([
    'Buy milk',
    'Read 2 chapters',
    'Buy 3 apples',
    'Room 101',
    'Ask may about march budget',
    'May',
    'Sun screen',
    'Call Sat',
    'Wed standup',
    'Go last friday',
    'Reviewed past week',
    'Met two days ago',
    'tomorrow',
    'friday',
    'Walk 30 minutes',
    'Read for 2 hours',
    'Plan the day',
    'Standup every monday 9am',
    'Gym every day at 7',
    'Plan 3 day trip',
    'Pack for 2 week holiday',
    'Mon-Fri standup notes',
    'study 4-5 hours',
    '',
  ])('leaves %j unchanged', (input) => {
    expect(p(input)).toEqual({ title: input, date: null, time: null, matched: null })
  })

  it.each([
    ['Call in 2 days', '2026-12-18'],
    ['Call in 2 hours', '2026-12-16'],
  ])('still parses %s', (input, date) => {
    expect(p(input).date).toBe(date)
  })

  it('a bare PM hour already passed today rolls to tomorrow', () => {
    const r = quickParse('Call at 5', new Date(2026, 11, 16, 18, 0))
    expect([r.date, r.time]).toEqual(['2026-12-17', '17:00'])
  })

  it('takes the last mention only', () => {
    const r = p('Call tomorrow about friday')
    expect(r.date).toBe('2026-12-18')
    expect(r.title).toBe('Call tomorrow about')
  })
})

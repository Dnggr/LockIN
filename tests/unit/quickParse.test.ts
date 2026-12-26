import { describe, expect, it } from 'vitest'
import { quickLabel, quickParse } from '../../src/tasks/quickParse'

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
    'Stretch every morning',
    'Clean every monday and call mom',
    'Meet every other monday and friday',
    'Backup every 0 days',
    'Gym every day except sunday',
    'Pills every day until friday',
    'Rent every month on the 40th',
    'every monday',
    'Wow!high',
    'Buy bread!',
    '!high',
    'Plan 3 day trip',
    'Pack for 2 week holiday',
    'Mon-Fri standup notes',
    'study 4-5 hours',
    '',
  ])('leaves %j unchanged', (input) => {
    expect(p(input)).toEqual({ title: input, date: null, time: null, matched: null, repeat: 'none', priority: 0 })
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

describe('repeats and priority', () => {
  // Now is Wednesday 2026-12-16, 10:00.
  it.each([
    ['Gym every day', 'Gym', '2026-12-16', null, 'daily', 0],
    ['Gym every day at 7', 'Gym', '2026-12-16', '19:00', 'daily', 0],
    ['Stretch every day 9am', 'Stretch', '2026-12-17', '09:00', 'daily', 0],
    ['Standup every monday 9am', 'Standup', '2026-12-21', '09:00', 'weekly', 0],
    ['Standup every mon 9am', 'Standup', '2026-12-21', '09:00', 'weekly', 0],
    ['Standup every wednesday 9am', 'Standup', '2026-12-23', '09:00', 'weekly', 0],
    ['Standup every wednesday 11am', 'Standup', '2026-12-16', '11:00', 'weekly', 0],
    ['Every thursday call mom', 'call mom', '2026-12-17', null, 'weekly', 0],
    ['Review every week friday', 'Review', '2026-12-18', null, 'weekly', 0],
    ['Water plants every other day', 'Water plants', '2026-12-16', null, '2 days', 0],
    ['Backup every 2 weeks friday', 'Backup', '2026-12-18', null, '2 weeks', 0],
    ['Sync every other monday 2pm', 'Sync', '2026-12-21', '14:00', '2 weeks', 0],
    ['Standup every weekday 9am', 'Standup', '2026-12-17', '09:00', 'on 1,2,3,4,5', 0],
    ['Standup every weekday', 'Standup', '2026-12-16', null, 'on 1,2,3,4,5', 0],
    ['Long run every weekend', 'Long run', '2026-12-19', null, 'on 0,6', 0],
    ['Gym every monday and friday', 'Gym', '2026-12-18', null, 'on 1,5', 0],
    ['Gym every mon, wed & fri 7am', 'Gym', '2026-12-18', '07:00', 'on 1,3,5', 0],
    ['Renew passport every year on jan 5', 'Renew passport', '2027-01-05', null, 'yearly', 0],
    ['Pay rent every month', 'Pay rent', '2026-12-16', null, 'monthly', 0],
    ['Pay rent every month on the 1st', 'Pay rent', '2027-01-01', null, 'monthly', 0],
    ['Pay rent every month 31st', 'Pay rent', '2026-12-31', null, 'monthly', 0],
    ['Pay rent !high', 'Pay rent', null, null, 'none', 3],
    ['!2 Pay rent tomorrow', 'Pay rent', '2026-12-17', null, 'none', 2],
    ['Gym !low every monday 7am', 'Gym', '2026-12-21', '07:00', 'weekly', 1],
  ])('%s', (input, title, date, time, repeat, priority) => {
    const { matched: _, ...r } = p(input)
    expect(r).toEqual({ title, date, time, repeat, priority })
  })
  it('the 31st skips a month without one, for the first date', () => {
    expect(quickParse('Pay every month on the 31st', new Date(2027, 1, 3)).date).toBe('2027-03-31')
  })
  it('says what was read', () => {
    expect(quickLabel(p('Gym every monday 7am !high'), '2026-12-16')).toBe('Mon, Dec 21 · 7:00 AM · Every week · 30 min · High priority')
    expect(quickLabel(p('Gym !low'), '2026-12-16')).toBe('Low priority')
  })
})

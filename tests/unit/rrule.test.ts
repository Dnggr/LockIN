import { describe, expect, it } from 'vitest'
import { countBefore, firstDay, formatRule, newRule, nthFor, parseRule, ruleDates, ruleLabel, shiftRule } from '../../src/calendar/rrule'

const dates = (start: string, rule: string, from: string, to: string) => ruleDates(start, parseRule(rule)!, from, to)

describe('ruleDates', () => {
  it('every 3 days, also when the window starts years later', () => {
    expect(dates('2026-12-01', 'FREQ=DAILY;INTERVAL=3', '2026-12-02', '2026-12-10')).toEqual(['2026-12-04', '2026-12-07', '2026-12-10'])
    const late = dates('2016-01-01', 'FREQ=DAILY;INTERVAL=3', '2026-12-01', '2026-12-07')
    expect(late).toHaveLength(late[0] === '2026-12-01' ? 3 : 2)
    expect(dates('2016-01-01', 'FREQ=DAILY;INTERVAL=3', '2016-01-01', '2026-12-07').slice(-late.length)).toEqual(late)
  })
  it('every 2 weeks on Mon and Wed counts weeks from the week it starts in', () => {
    // 2026-12-16 is a Wednesday.
    expect(dates('2026-12-16', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE', '2026-12-01', '2027-01-15')).toEqual(['2026-12-16', '2026-12-28', '2026-12-30', '2027-01-11', '2027-01-13'])
  })
  it('the week start decides which week a Sunday is in', () => {
    expect(dates('2026-12-15', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,SU', '2026-12-01', '2027-01-04')).toEqual(['2026-12-15', '2026-12-20', '2026-12-29', '2027-01-03'])
    expect(dates('2026-12-15', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,SU;WKST=SU', '2026-12-01', '2027-01-04')).toEqual(['2026-12-15', '2026-12-27', '2026-12-29'])
  })
  it('monthly on the 31st and yearly on 29 February pass over the months without it', () => {
    expect(dates('2026-10-31', 'FREQ=MONTHLY', '2026-10-01', '2027-04-30')).toEqual(['2026-10-31', '2026-12-31', '2027-01-31', '2027-03-31'])
    expect(dates('2024-02-29', 'FREQ=YEARLY', '2024-01-01', '2032-12-31')).toEqual(['2024-02-29', '2028-02-29', '2032-02-29'])
  })
  it('third Tuesday, last Friday, and Thanksgiving', () => {
    expect(dates('2026-12-15', 'FREQ=MONTHLY;BYDAY=3TU', '2027-01-01', '2027-03-31')).toEqual(['2027-01-19', '2027-02-16', '2027-03-16'])
    expect(dates('2026-12-25', 'FREQ=MONTHLY;BYDAY=-1FR', '2027-01-01', '2027-02-28')).toEqual(['2027-01-29', '2027-02-26'])
    expect(dates('2026-11-26', 'FREQ=YEARLY;BYDAY=4TH', '2027-01-01', '2028-12-31')).toEqual(['2027-11-25', '2028-11-23'])
  })
  it('ends after a number of times or on a day, that day included', () => {
    expect(dates('2026-12-01', 'FREQ=DAILY;COUNT=3', '2026-12-02', '2027-12-31')).toEqual(['2026-12-02', '2026-12-03'])
    expect(dates('2026-12-01', 'FREQ=DAILY;UNTIL=20261203', '2026-12-02', '2027-12-31')).toEqual(['2026-12-02', '2026-12-03'])
    expect(dates('2026-12-01', 'FREQ=DAILY;COUNT=3', '2027-12-02', '2027-12-31')).toEqual([])
  })
})

describe('parseRule', () => {
  it('reads what it writes', () => {
    for (const r of ['FREQ=DAILY', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20270131;WKST=SU', 'FREQ=MONTHLY;BYDAY=-1FR;COUNT=5', 'FREQ=YEARLY']) {
      expect(formatRule(parseRule(r)!).split(';').sort()).toEqual(r.split(';').sort())
    }
  })
  it('refuses what it cannot show', () => {
    for (const r of ['', 'FREQ=HOURLY', 'FREQ=MONTHLY;BYDAY=MO,TU', 'FREQ=MONTHLY;BYSETPOS=1;BYDAY=MO', 'FREQ=WEEKLY;BYDAY=XX', 'FREQ=DAILY;INTERVAL=0', 'FREQ=DAILY;UNTIL=soon', null, 5]) {
      expect(parseRule(r)).toBeNull()
    }
    expect(parseRule('FREQ=MONTHLY;BYMONTHDAY=15', '2026-12-16')).toBeNull()
    expect(parseRule('FREQ=MONTHLY;BYMONTHDAY=16', '2026-12-16')).toEqual(newRule('month'))
    expect(parseRule('FREQ=YEARLY;BYDAY=4TH', '2026-11-26')).toBeNull()
  })
  it('reads daily on weekdays as weekly', () => {
    expect(parseRule('FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR')).toEqual(newRule('week', { days: [1, 2, 3, 4, 5] }))
  })
})

it('firstDay, countBefore and nthFor', () => {
  expect(firstDay('2026-12-16', newRule('week', { days: [1] }))).toBe('2026-12-21')
  expect(firstDay('2026-12-16', newRule('month', { nth: { n: 1, day: 1 } }))).toBe('2027-01-04')
  expect(countBefore('2026-12-01', newRule('day'), '2026-12-04')).toBe(3)
  expect(nthFor('2026-12-15')).toEqual({ n: 3, day: 2 })
  expect(nthFor('2026-12-29')).toEqual({ n: -1, day: 2 })
})

it('shiftRule moves the weekdays and the end along, over the end of a week too', () => {
  expect(shiftRule(newRule('week', { days: [5, 6], until: '2026-12-31' }), 1, '2026-12-19')).toMatchObject({ days: [0, 6], until: '2027-01-01' })
  expect(shiftRule(newRule('week', { days: [0] }), -1, '2026-12-19')).toMatchObject({ days: [6] })
  expect(shiftRule(newRule('month', { nth: { n: 3, day: 2 } }), 1, '2026-12-16')).toMatchObject({ nth: { n: 3, day: 3 } })
})

it('ruleLabel', () => {
  const label = (r: string) => ruleLabel(parseRule(r)!, '2026-12-15')
  expect(label('FREQ=DAILY')).toBe('Every day')
  expect(label('FREQ=WEEKLY')).toBe('Every week on Tue')
  expect(label('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR')).toBe('Every weekday')
  expect(label('FREQ=WEEKLY;INTERVAL=2;BYDAY=SU,MO;UNTIL=20270131')).toBe('Every 2 weeks on Mon, Sun until Jan 31, 2027')
  expect(label('FREQ=MONTHLY;BYDAY=3TU;COUNT=4')).toBe('Every month on the third Tuesday, 4 times')
  expect(label('FREQ=MONTHLY')).toBe('Every month on day 15')
})

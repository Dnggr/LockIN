import { describe, expect, it } from 'vitest'
import { dayRange, emptyDay, exerciseMinutes, MOOD_LABELS, series, sleepHours, type HealthDay } from '../../src/health/healthModel'

describe('sleepHours', () => {
  it('crosses midnight', () => expect(sleepHours('23:30', '07:00')).toBe(7.5))
  it('after midnight start', () => expect(sleepHours('01:00', '09:15')).toBe(8.25))
  it('equal times is 0', () => expect(sleepHours('22:00', '22:00')).toBe(0))
  it('null on either side', () => {
    expect(sleepHours(null, '07:00')).toBeNull()
    expect(sleepHours('23:00', null)).toBeNull()
    expect(sleepHours(null, null)).toBeNull()
  })
})

describe('dayRange', () => {
  it('7 days across a month end, oldest first', () => {
    expect(dayRange('2026-03-02', 7)).toEqual([
      '2026-02-24', '2026-02-25', '2026-02-26', '2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02',
    ])
  })
})

describe('series and exerciseMinutes', () => {
  const d1: HealthDay = { ...emptyDay('2026-03-01'), water: 5, exercise: [
    { id: 'a', type: 'Walk', minutes: 20, at: 1 },
    { id: 'b', type: 'Run', minutes: 25, at: 2 },
  ] }
  it('series gives null where there is no doc', () => {
    expect(series([d1], ['2026-02-28', '2026-03-01'], (d) => d.water)).toEqual([null, 5])
  })
  it('series keeps a picked null', () => {
    expect(series([d1], ['2026-03-01'], () => null)).toEqual([null])
  })
  it('exerciseMinutes sums', () => expect(exerciseMinutes(d1)).toBe(45))
  it('emptyDay', () => {
    expect(emptyDay('2026-03-01')).toMatchObject({ water: 0, sleepStart: null, sleepEnd: null, exercise: [], mood: null, moodNote: '' })
    expect(MOOD_LABELS[3]).toBe('Okay')
  })
})

import { describe, expect, it } from 'vitest'
import { addWorkdays, entryHours, logSummary, type HoursEntry, type HoursLog } from '../../src/templates/ojtModel'

const log: HoursLog = { id: 'l', name: 'OJT', targetHours: 486, createdAt: 1, deletedAt: null }
const e = (id: string, date: string, timeIn: string, timeOut: string, breakMin: number, extra: Partial<HoursEntry> = {}): HoursEntry => ({
  id, logId: 'l', date, timeIn, timeOut, breakMin, work: '', createdAt: 1, deletedAt: null, ...extra,
})

describe('entryHours', () => {
  it('works out hand-calculated spans', () => {
    expect(entryHours({ timeIn: '08:00', timeOut: '17:00', breakMin: 60 })).toBe(8)
    expect(entryHours({ timeIn: '22:00', timeOut: '06:30', breakMin: 30 })).toBe(8) // across midnight: 8.5 h - 0.5 h
    expect(entryHours({ timeIn: '09:15', timeOut: '12:00', breakMin: 0 })).toBe(2.75)
    expect(entryHours({ timeIn: '09:00', timeOut: '09:30', breakMin: 60 })).toBe(0) // clamped, never negative
    expect(entryHours({ timeIn: '09:00', timeOut: '09:00', breakMin: 0 })).toBe(0) // same time = empty span
  })
})

describe('addWorkdays', () => {
  it('skips the weekend', () => {
    expect(addWorkdays('2026-12-18', 1)).toBe('2026-12-21') // Fri -> Mon
    expect(addWorkdays('2026-12-19', 1)).toBe('2026-12-21') // Sat -> Mon
    expect(addWorkdays('2026-12-16', 1)).toBe('2026-12-17')
  })
  it('counts 54 working days after Wed 2026-12-16 as 2027-03-02', () => {
    // By hand, Mon-Fri days after Wed Dec 16 2026 (Dec 28 2026 and Feb 1 2027 and Mar 1 2027 are Mondays):
    //  Dec 17, 18                      -> 2
    //  Dec 21-25, Dec 28-Jan 1         -> 12
    //  Jan 4-8, 11-15, 18-22, 25-29    -> 32
    //  Feb 1-5, 8-12, 15-19, 22-26     -> 52
    //  Mar 1 (53), Mar 2 (54)          -> Tue Mar 2 2027
    expect(addWorkdays('2026-12-16', 54)).toBe('2027-03-02')
  })
})

describe('logSummary', () => {
  const entries = [
    e('a', '2026-12-14', '08:00', '17:00', 60), // 8
    e('b', '2026-12-15', '08:00', '17:30', 60), // 8.5
    e('c', '2026-12-15', '18:00', '19:00', 0), // 1
  ]
  it('matches the hand calculation', () => {
    const s = logSummary(log, entries, '2026-12-16')
    expect(s.total).toBe(17.5)
    expect(s.remaining).toBe(468.5)
    expect(s.avgPerDay).toBe(8.75) // 17.5 over 2 days
    expect(s.finish).toBe('2027-03-02') // ceil(468.5 / 8.75) = ceil(53.54) = 54 workdays
    expect(s.perDay).toEqual([{ date: '2026-12-14', hours: 8 }, { date: '2026-12-15', hours: 9.5 }])
  })
  it('ignores trashed entries and other logs', () => {
    const s = logSummary(log, [...entries, e('d', '2026-12-16', '08:00', '17:00', 0, { deletedAt: 5 }), e('x', '2026-12-16', '08:00', '17:00', 0, { logId: 'other' })], '2026-12-16')
    expect(s.total).toBe(17.5)
  })
  it('has no finish without entries and is done at the target', () => {
    expect(logSummary(log, [], '2026-12-16')).toMatchObject({ total: 0, remaining: 486, avgPerDay: null, finish: null })
    const s = logSummary({ ...log, targetHours: 17.5 }, entries, '2026-12-16')
    expect(s.remaining).toBe(0)
    expect(s.finish).toBe('done')
  })
  it('has no finish when all entries are zero hours', () => {
    expect(logSummary(log, [e('z', '2026-12-14', '09:00', '09:00', 0)], '2026-12-16').finish).toBeNull()
  })
})

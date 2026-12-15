import { describe, expect, it } from 'vitest'
import { addDays, addMonthsClamped, daysBetween, monthGrid, todayStr, weekDays } from '../../src/tasks/dates'

describe('dates', () => {
  it('todayStr uses local getters', () => {
    expect(todayStr(new Date(2026, 11, 15, 23, 59))).toBe('2026-12-15')
    expect(todayStr(new Date(2026, 0, 1, 0, 0))).toBe('2026-01-01')
  })
  it('addDays crosses month and year', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(addDays('2026-12-15', 0)).toBe('2026-12-15')
  })
  it('addMonthsClamped clamps to month end', () => {
    expect(addMonthsClamped('2027-01-31', 1)).toBe('2027-02-28')
    expect(addMonthsClamped('2028-01-31', 1)).toBe('2028-02-29')
    expect(addMonthsClamped('2028-02-29', 12)).toBe('2029-02-28')
    expect(addMonthsClamped('2026-12-15', 1)).toBe('2027-01-15')
    expect(addMonthsClamped('2026-01-31', -2)).toBe('2025-11-30')
  })
  it('daysBetween is signed and DST-safe', () => {
    expect(daysBetween('2026-12-15', '2026-12-25')).toBe(10)
    expect(daysBetween('2026-12-25', '2026-12-15')).toBe(-10)
    expect(daysBetween('2026-03-01', '2026-04-01')).toBe(31)
    expect(daysBetween('2026-03-08', '2026-03-09')).toBe(1)
  })
  it('monthGrid is 6 weeks x 7', () => {
    const g = monthGrid(2026, 11, 1)
    expect(g).toHaveLength(6)
    for (const row of g) expect(row).toHaveLength(7)
    expect(g[0][0]).toBe('2026-11-30')
    expect(g[5][6]).toBe('2027-01-10')
    expect(monthGrid(2026, 11, 0)[0][0]).toBe('2026-11-29')
    expect(monthGrid(2026, 1, 1)[0][0]).toBe('2026-01-26')
    expect(monthGrid(2026, 1, 1)).toHaveLength(6)
  })
  it('weekDays returns 7 days from the week start', () => {
    expect(weekDays('2026-12-15', 1)).toEqual([
      '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20',
    ])
    expect(weekDays('2026-12-15', 0)[0]).toBe('2026-12-13')
    expect(weekDays('2026-12-13', 1)[0]).toBe('2026-12-07')
  })
})

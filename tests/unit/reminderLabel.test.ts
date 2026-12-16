import { describe, expect, it } from 'vitest'
import { fromLocalInput, reminderLabel } from '../../src/reminders/reminderLabel'

const at = (y: number, m: number, d: number, h: number, min: number) => new Date(y, m - 1, d, h, min).getTime()

describe('reminderLabel', () => {
  it('shows HH:MM on the same local day', () => {
    expect(reminderLabel(at(2026, 12, 17, 9, 5), at(2026, 12, 17, 0, 1))).toBe('09:05')
    expect(reminderLabel(at(2026, 12, 17, 23, 59), at(2026, 12, 17, 8, 0))).toBe('23:59')
  })
  it('shows MMM D HH:MM on another day', () => {
    expect(reminderLabel(at(2026, 12, 17, 9, 0), at(2026, 12, 16, 22, 0))).toBe('Dec 17 09:00')
    expect(reminderLabel(at(2026, 12, 1, 14, 30), at(2026, 12, 16, 22, 0))).toBe('Dec 1 14:30')
  })
  it('works across a year end', () => {
    expect(reminderLabel(at(2027, 1, 2, 7, 15), at(2026, 12, 31, 23, 0))).toBe('Jan 2 07:15')
  })
})

describe('fromLocalInput', () => {
  it('reads a local datetime-local value', () => {
    expect(fromLocalInput('2026-12-17T09:30')).toBe(at(2026, 12, 17, 9, 30))
  })
  it('is null for empty, partial, or a year prefix being typed (outside 2000–2100)', () => {
    expect(fromLocalInput('')).toBeNull()
    expect(fromLocalInput('2026-12-17')).toBeNull()
    expect(fromLocalInput('0002-12-17T09:30')).toBeNull()
    expect(fromLocalInput('0202-12-17T09:30')).toBeNull()
    expect(fromLocalInput('2101-01-01T00:00')).toBeNull()
    expect(fromLocalInput('2100-12-31T23:59')).toBe(at(2100, 12, 31, 23, 59))
  })
})

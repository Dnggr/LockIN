import { describe, expect, it } from 'vitest'
import { reminderLabel } from '../../src/reminders/reminderLabel'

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

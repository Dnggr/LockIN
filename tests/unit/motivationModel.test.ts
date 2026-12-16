import { describe, expect, it } from 'vitest'
import { BUILTIN_QUOTES } from '../../src/motivation/builtinQuotes'
import {
  djb2,
  goalProgress,
  isScheduled,
  quoteOfDay,
  streak,
  type Goal,
  type Habit,
  type Quote,
} from '../../src/motivation/motivationModel'

function refHash(s: string): number {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0
  return h
}

// 2026-12-14 is a Monday.
const MON = '2026-12-14'
const habit = (checked: string[], over: Partial<Habit> = {}): Habit => ({
  id: 'h',
  name: 'Run',
  days: [1, 3, 5],
  checkins: Object.fromEntries(checked.map((d) => [d, true as const])),
  createdAt: new Date(2026, 0, 1).getTime(),
  deletedAt: null,
  ...over,
})

describe('builtin quotes', () => {
  it('has at least 60, each with text and author', () => {
    expect(BUILTIN_QUOTES.length).toBeGreaterThanOrEqual(60)
    for (const q of BUILTIN_QUOTES) {
      expect(q.text.trim()).not.toBe('')
      expect(q.author.trim()).not.toBe('')
    }
  })
})

describe('djb2 and quoteOfDay', () => {
  it('matches the reference algorithm', () => {
    expect(djb2('2026-12-16')).toBe(refHash('2026-12-16'))
    expect(djb2('')).toBe(5381)
    expect(djb2('2026-12-16')).toBeGreaterThanOrEqual(0)
  })
  it('is stable for a date and uses built-ins only with no user quotes', () => {
    const a = quoteOfDay('2026-12-16', [])
    expect(quoteOfDay('2026-12-16', [])).toEqual(a)
    expect(a.id).toBeNull()
    expect(BUILTIN_QUOTES.some((q) => q.text === a.text && q.author === a.author)).toBe(true)
  })
  it('appends user quotes sorted by createdAt', () => {
    const n = BUILTIN_QUOTES.length
    const user: Quote[] = [
      { id: 'b', text: 'B', author: '', createdAt: 2 },
      { id: 'a', text: 'A', author: '', createdAt: 1 },
    ]
    let date = ''
    for (let i = 1; i < 400; i++) {
      const d = `2027-01-${String((i % 28) + 1).padStart(2, '0')}`
      if (djb2(d) % (n + 2) === n) { date = d; break }
    }
    expect(date).not.toBe('')
    expect(quoteOfDay(date, user).id).toBe('a')
  })
})

describe('isScheduled', () => {
  it('uses the local weekday', () => {
    expect(isScheduled(habit([]), MON)).toBe(true)
    expect(isScheduled(habit([]), '2026-12-15')).toBe(false)
  })
})

describe('streak (Mon/Wed/Fri)', () => {
  it('counts 3 when the last three scheduled days are checked, today Friday checked', () => {
    expect(streak(habit(['2026-12-14', '2026-12-16', '2026-12-18']), '2026-12-18')).toBe(3)
  })
  it('counts 3 on a Saturday', () => {
    expect(streak(habit(['2026-12-14', '2026-12-16', '2026-12-18']), '2026-12-19')).toBe(3)
  })
  it('does not break when today is scheduled and still unchecked', () => {
    expect(streak(habit(['2026-12-14', '2026-12-16']), '2026-12-18')).toBe(2)
  })
  it('stops at an unchecked scheduled day', () => {
    expect(streak(habit(['2026-12-14', '2026-12-18']), '2026-12-18')).toBe(1)
  })
  it('is 0 when created yesterday with nothing checked', () => {
    const h = habit([], { createdAt: new Date(2026, 11, 17, 10).getTime() })
    expect(streak(h, '2026-12-18')).toBe(0)
  })
  it('does not look before the creation date', () => {
    const h = habit(['2026-12-14', '2026-12-16'], { createdAt: new Date(2026, 11, 16, 9).getTime() })
    expect(streak(h, '2026-12-16')).toBe(1)
  })
})

describe('goalProgress', () => {
  const g = (current: number, target: number): Goal => ({ id: 'g', name: 'g', target, current, unit: '', createdAt: 0, deletedAt: null })
  it('caps at 1 and floors at 0', () => {
    expect(goalProgress(g(5, 10))).toBe(0.5)
    expect(goalProgress(g(15, 10))).toBe(1)
    expect(goalProgress(g(-3, 10))).toBe(0)
  })
})

// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { dueNow, lateBody, pruneFired, type ScheduleItem } from '../../electron/reminderSchedule'

const MIN = 60_000
const HOUR = 60 * MIN
const now = new Date(2026, 11, 16, 9, 0).getTime()
const item = (id: string, at: number): ScheduleItem => ({ id, at, title: 'Pay rent', body: 'Reminder', route: '/tasks/a' })

describe('dueNow', () => {
  it('fires an item due 1 min ago, not one due in 1 min', () => {
    const past = item('task:a@1', now - MIN)
    const future = item('task:b@2', now + MIN)
    expect(dueNow([past, future], {}, now)).toEqual([past])
  })
  it('skips items more than 24 h late (missed window)', () => {
    expect(dueNow([item('task:a@1', now - 25 * HOUR)], {}, now)).toEqual([])
  })
  it('skips items already fired', () => {
    expect(dueNow([item('task:a@1', now - MIN)], { 'task:a@1': now - 30_000 }, now)).toEqual([])
  })
  it('fires again when the reminder moves to a new time (new id)', () => {
    const moved = item(`task:a@${now - MIN}`, now - MIN)
    expect(dueNow([moved], { [`task:a@${now - 2 * HOUR}`]: now - 2 * HOUR }, now)).toEqual([moved])
  })
  it('after a 3 h gap the due items fire once', () => {
    const items = [item('task:a@1', now - 3 * HOUR), item('task:b@2', now - HOUR), item('task:c@3', now + HOUR)]
    const first = dueNow(items, {}, now)
    expect(first.map((i) => i.id)).toEqual(['task:a@1', 'task:b@2'])
    const fired = Object.fromEntries(first.map((i) => [i.id, now]))
    expect(dueNow(items, fired, now + CHECK)).toEqual([])
  })
})
const CHECK = 15_000

describe('lateBody', () => {
  it('leaves the body alone when at most 2 min late', () => {
    expect(lateBody(item('x', now - MIN), now)).toBe('Reminder')
  })
  it('adds the due time when late', () => {
    const at = new Date(2026, 11, 16, 7, 0).getTime()
    expect(lateBody(item('x', at), now)).toBe('Reminder (was due at 07:00)')
  })
})

describe('pruneFired', () => {
  it('drops entries older than 7 days', () => {
    const fired = { old: now - 8 * 24 * HOUR, recent: now - 6 * 24 * HOUR }
    expect(pruneFired(fired, now)).toEqual({ recent: now - 6 * 24 * HOUR })
  })
})

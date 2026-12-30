import { describe, expect, it } from 'vitest'
import { extendTimer, pauseTimer, startTimer } from '../../src/focus/timerModel'
import { reminderItems } from '../../src/reminders/reminderItems'
import type { Task } from '../../src/tasks/taskModel'
import { calEvent } from './calEvent'

const AT = new Date(2026, 11, 16, 9, 0).getTime()
const NOW = AT - 3600_000

function task(over: Partial<Task>): Task {
  return {
    id: 't1', title: 'Pay rent', notes: '', priority: 0, deadline: null, targetDate: null, estimateMin: null,
    limitMin: null, actualMin: null, status: 'open', reminderAt: AT, repeat: 'none', pageId: null, seriesId: null,
    completedAt: null, updatedAt: 0, syncedAt: null, deletedAt: null, ...over,
  }
}

describe('reminderItems', () => {
  it('gives an item for an open task with a reminder', () => {
    expect(reminderItems([task({})], null)).toEqual([
      { id: `task:t1@${AT}`, at: AT, title: 'Pay rent', body: 'Reminder', route: '/tasks/t1' },
    ])
  })
  it('skips done, trashed and no-reminder tasks', () => {
    const tasks = [task({ id: 'a', status: 'done' }), task({ id: 'b', deletedAt: 1 }), task({ id: 'c', reminderAt: null })]
    expect(reminderItems(tasks, null)).toEqual([])
  })
  it('gives a task timer item', () => {
    const t = startTimer('task', 't1', 'Pay rent', 25, NOW)
    expect(reminderItems([], t)).toEqual([
      { id: `timer:${NOW}:task:0`, at: NOW + 25 * 60_000, title: "Time's up.", body: 'Pay rent', route: '/tasks/t1' },
    ])
  })
  it('gives work and break items', () => {
    const [work] = reminderItems([], startTimer('work', null, 'Focus', 25, NOW))
    expect(work).toEqual({
      id: `timer:${NOW}:work:0`, at: NOW + 25 * 60_000, title: 'Focus block done', body: 'Take a 5 minute break.', route: '/focus',
    })
    const [brk] = reminderItems([], startTimer('break', null, 'Break', 5, NOW))
    expect(brk).toEqual({
      id: `timer:${NOW}:break:0`, at: NOW + 5 * 60_000, title: 'Break over', body: 'Start the next block when ready.', route: '/focus',
    })
  })
  it('gives no timer item while paused', () => {
    expect(reminderItems([], pauseTimer(startTimer('task', 't1', 'Pay rent', 25, NOW), NOW + 60_000))).toEqual([])
  })
  it('extending changes the timer id and end', () => {
    const [before] = reminderItems([], startTimer('task', 't1', 'Pay rent', 25, NOW))
    const [after] = reminderItems([], extendTimer(startTimer('task', 't1', 'Pay rent', 25, NOW)))
    expect(after.id).toBe(`timer:${NOW}:task:1`)
    expect(after.id).not.toBe(before.id)
    expect(after.at).toBe(before.at + 10 * 60_000)
  })
})

describe('event reminders', () => {
  const now = new Date(2026, 11, 16, 12).getTime()
  const of = (patch: Parameters<typeof calEvent>[0]) => reminderItems([], null, [calEvent({ reminders: [30], ...patch })], now)
  it('says when and where, and opens that day', () => {
    const at = new Date(2026, 11, 17, 8, 30).getTime()
    expect(of({ date: '2026-12-17', place: 'Room 204' })).toEqual([
      { id: `event:e1@${at}`, at, title: 'Class', body: 'Thu, Dec 17, 9:00 AM, Room 204', route: '/calendar?view=day&d=2026-12-17&event=e1' },
    ])
  })
  it('a daily event gives one a day for 60 days, the same list all day long', () => {
    const items = of({ date: '2020-01-01', rrule: 'FREQ=DAILY' })
    expect(items.length).toBeGreaterThanOrEqual(61)
    expect(items.length).toBeLessThanOrEqual(63)
    expect(reminderItems([], null, [calEvent({ date: '2020-01-01', rrule: 'FREQ=DAILY', reminders: [30] })], now + 3_600_000)).toEqual(items)
  })
  it('nothing to remind of when it was made or changed after that time', () => {
    expect(of({ updatedAt: now, time: '09:00' })).toEqual([])
    expect(of({ updatedAt: now, time: '15:00' })).toHaveLength(1)
  })
  it('leaves out trashed events and those without a reminder; reaches a reminder set weeks before', () => {
    expect(of({ deletedAt: 1 })).toEqual([])
    expect(of({ reminders: [] })).toEqual([])
    expect(of({ date: '2027-03-01', reminders: [28 * 1440] })).toHaveLength(1)
  })
})

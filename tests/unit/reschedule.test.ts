import { describe, expect, it } from 'vitest'
import { rescheduleTo } from '../../src/calendar/reschedule'
import type { Task } from '../../src/tasks/taskModel'

const task = (patch: Partial<Task>): Task => ({
  id: 't', title: 't', notes: '', priority: 0, deadline: null, targetDate: null, estimateMin: 25, limitMin: 19,
  actualMin: null, status: 'open', reminderAt: null, repeat: 'none', pageId: null, seriesId: null,
  completedAt: null, updatedAt: 0, syncedAt: null, deletedAt: null, ...patch,
})

describe('rescheduleTo (R4)', () => {
  it('moves only the target when one is set', () => {
    expect(rescheduleTo(task({ deadline: '2026-12-20', targetDate: '2026-12-16' }), '2026-12-18')).toEqual({ targetDate: '2026-12-18' })
  })
  it('moves the deadline when there is no target', () => {
    expect(rescheduleTo(task({ deadline: '2026-12-20' }), '2026-12-22')).toEqual({ deadline: '2026-12-22' })
  })
  it('moves both when the target lands after the deadline', () => {
    expect(rescheduleTo(task({ deadline: '2026-12-20', targetDate: '2026-12-16' }), '2026-12-25')).toEqual({
      targetDate: '2026-12-25', deadline: '2026-12-25',
    })
  })
  it('a target dropped on the deadline day leaves the deadline', () => {
    expect(rescheduleTo(task({ deadline: '2026-12-20', targetDate: '2026-12-16' }), '2026-12-20')).toEqual({ targetDate: '2026-12-20' })
  })
  it('a target-only task moves its target', () => {
    expect(rescheduleTo(task({ targetDate: '2026-12-16' }), '2026-12-18')).toEqual({ targetDate: '2026-12-18' })
  })
  describe('reminder follows the day (Q-4)', () => {
    const at = (d: number, h: number, m: number) => new Date(2030, 11, d, h, m).getTime()
    it('shifts reminderAt by the same days, keeping the clock time', () => {
      const r = rescheduleTo(task({ deadline: '2030-12-18', reminderAt: at(18, 14, 0) }), '2030-12-22')
      expect(r).toEqual({ deadline: '2030-12-22', reminderAt: at(22, 14, 0) })
    })
    it('shifts backwards too', () => {
      const r = rescheduleTo(task({ targetDate: '2030-12-22', reminderAt: at(22, 9, 30) }), '2030-12-19')
      expect(r.reminderAt).toBe(at(19, 9, 30))
    })
    it('keeps a reminder when the task had no date', () => {
      expect(rescheduleTo(task({ reminderAt: at(18, 14, 0) }), '2030-12-22')).toEqual({ deadline: '2030-12-22' })
    })
    it('leaves reminderAt out when there is none', () => {
      expect('reminderAt' in rescheduleTo(task({ deadline: '2030-12-18' }), '2030-12-22')).toBe(false)
    })
    it('clears a reminder that the move would put in the past', () => {
      const past = new Date(2020, 11, 22, 9, 0).getTime()
      const r = rescheduleTo(task({ deadline: '2020-12-22', reminderAt: past }), '2020-12-19')
      expect(r).toEqual({ deadline: '2020-12-19', reminderAt: null })
    })
  })
})

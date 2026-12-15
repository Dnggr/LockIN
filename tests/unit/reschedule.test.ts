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
})

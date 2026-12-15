import { describe, expect, it } from 'vitest'
import {
  bucket, isOverdue, limitFor, needsSplit, nextOccurrence, suggestTarget, taskDay, validateTask, TITLE_MAX,
  type Task,
} from '../../src/tasks/taskModel'
import { addDays } from '../../src/tasks/dates'

const mk = (o: Partial<Task> = {}): Task => ({
  id: 't1', title: 'T', notes: '', priority: 0, deadline: null, targetDate: null, estimateMin: null,
  limitMin: null, actualMin: null, status: 'open', reminderAt: null, repeat: 'none', pageId: null,
  seriesId: null, completedAt: null, updatedAt: 0, syncedAt: null, deletedAt: null, ...o,
})

describe('limitFor / suggestTarget / needsSplit', () => {
  it('limitFor rounds', () => {
    expect(limitFor(60, 75)).toBe(45)
    expect(limitFor(25, 75)).toBe(19)
    expect(limitFor(45, 50)).toBe(23)
    expect(limitFor(90, 100)).toBe(90)
  })
  it('suggestTarget', () => {
    expect(suggestTarget('2026-12-15', '2026-12-17')).toBeNull()
    expect(suggestTarget('2026-12-15', '2026-12-18')).toBe('2026-12-16')
    expect(suggestTarget('2026-12-15', '2026-12-25')).toBe('2026-12-20')
    expect(suggestTarget('2026-12-15', '2026-12-10')).toBeNull()
  })
  it('needsSplit', () => {
    expect(needsSplit(91)).toBe(true)
    expect(needsSplit(90)).toBe(false)
    expect(needsSplit(null)).toBe(false)
  })
  it('TITLE_MAX', () => expect(TITLE_MAX).toBe(1000))
})

describe('taskDay / isOverdue', () => {
  it('prefers target', () => {
    expect(taskDay(mk({ deadline: '2026-12-20', targetDate: '2026-12-18' }))).toBe('2026-12-18')
    expect(taskDay(mk({ deadline: '2026-12-20' }))).toBe('2026-12-20')
    expect(taskDay(mk())).toBeNull()
  })
  it('isOverdue', () => {
    expect(isOverdue(mk({ deadline: '2026-12-14' }), '2026-12-15')).toBe(true)
    expect(isOverdue(mk({ deadline: '2026-12-15' }), '2026-12-15')).toBe(false)
    expect(isOverdue(mk(), '2026-12-15')).toBe(false)
    expect(isOverdue(mk({ deadline: '2026-12-14', status: 'done' }), '2026-12-15')).toBe(false)
  })
})

describe('validateTask', () => {
  const ok = { title: 'x', deadline: null, targetDate: null, estimateMin: null }
  it('messages', () => {
    expect(validateTask(ok)).toBeNull()
    expect(validateTask({ ...ok, title: '   ' })).toBe('Title is required.')
    expect(validateTask({ ...ok, deadline: '2026-12-20' })).toBe('How long should this take? Dated tasks need an estimate.')
    expect(validateTask({ ...ok, targetDate: '2026-12-20' })).toBe('How long should this take? Dated tasks need an estimate.')
    expect(validateTask({ ...ok, deadline: '2026-12-20', targetDate: '2026-12-21', estimateMin: 30 }))
      .toBe('Target date must be on or before the deadline.')
    expect(validateTask({ ...ok, deadline: '2026-12-20', targetDate: '2026-12-20', estimateMin: 30 })).toBeNull()
    expect(validateTask({ ...ok, estimateMin: 30 })).toBeNull()
  })
})

describe('nextOccurrence', () => {
  it('weekly shifts both dates', () => {
    const n = nextOccurrence(
      mk({ id: 'a', seriesId: 's', repeat: 'weekly', deadline: '2026-12-15', targetDate: '2026-12-14', estimateMin: 30,
        limitMin: 23, pageId: 'p', status: 'done', completedAt: 5, actualMin: 20, reminderAt: 9, title: 'W', priority: 2 }),
      '2026-12-15',
    )!
    expect(n.id).toBe('s_2026-12-21')
    expect(n.data).toMatchObject({
      deadline: '2026-12-22', targetDate: '2026-12-21', status: 'open', completedAt: null, actualMin: null,
      pageId: null, seriesId: 's', deletedAt: null, reminderAt: null, title: 'W', priority: 2, estimateMin: 30,
      limitMin: 23, repeat: 'weekly',
    })
    expect(n.data).not.toHaveProperty('id')
    expect(n.data).not.toHaveProperty('syncedAt')
  })
  it('uses own id when no seriesId', () => {
    const n = nextOccurrence(mk({ id: 'abc', repeat: 'daily', deadline: '2026-12-15', estimateMin: 15 }), '2026-12-15')!
    expect(n.id).toBe('abc_2026-12-16')
    expect(n.data.seriesId).toBe('abc')
  })
  it('none -> null', () => expect(nextOccurrence(mk(), '2026-12-15')).toBeNull())
  it('undated weekly', () => {
    const n = nextOccurrence(mk({ id: 'a', seriesId: 's', repeat: 'weekly' }), '2026-12-15')!
    expect(n.id).toBe(`s_${addDays('2026-12-15', 7)}`)
    expect(n.data.deadline).toBeNull()
    expect(n.data.targetDate).toBeNull()
  })
  it('monthly clamps', () => {
    const n = nextOccurrence(mk({ id: 'a', repeat: 'monthly', deadline: '2027-01-31', estimateMin: 15 }), '2027-01-31')!
    expect(n.data.deadline).toBe('2027-02-28')
    expect(n.id).toBe('a_2027-02-28')
  })
  it('undated monthly uses today shifted', () => {
    expect(nextOccurrence(mk({ id: 'a', repeat: 'monthly' }), '2026-01-31')!.id).toBe('a_2026-02-28')
  })
})

describe('bucket', () => {
  const today = '2026-12-15'
  it('splits and orders', () => {
    const tasks = [
      mk({ id: 'todayLow', title: 'b', deadline: today, priority: 1 }),
      mk({ id: 'overdueLow', title: 'c', deadline: '2026-12-10', priority: 0 }),
      mk({ id: 'todayHigh', title: 'a', targetDate: today, priority: 3 }),
      mk({ id: 'todayHigh2', title: 'z', deadline: today, priority: 3 }),
      mk({ id: 'up2', deadline: '2026-12-20', priority: 1 }),
      mk({ id: 'up1hi', deadline: '2026-12-17', priority: 3 }),
      mk({ id: 'up1lo', deadline: '2026-12-17', priority: 1 }),
      mk({ id: 'nd1', priority: 1, updatedAt: 1 }),
      mk({ id: 'nd2', priority: 1, updatedAt: 9 }),
      mk({ id: 'nd3', priority: 3, updatedAt: 0 }),
      mk({ id: 'd1', status: 'done', completedAt: 1 }),
      mk({ id: 'd2', status: 'done', completedAt: 2 }),
      mk({ id: 'gone', deadline: today, deletedAt: 1 }),
      mk({ id: 'goneDone', status: 'done', completedAt: 3, deletedAt: 1 }),
    ]
    const b = bucket(tasks, today)
    expect(b.today.map((t) => t.id)).toEqual(['overdueLow', 'todayHigh', 'todayHigh2', 'todayLow'])
    expect(b.upcoming.map((t) => t.id)).toEqual(['up1hi', 'up1lo', 'up2'])
    expect(b.noDate.map((t) => t.id)).toEqual(['nd3', 'nd2', 'nd1'])
    expect(b.done.map((t) => t.id)).toEqual(['d2', 'd1'])
  })
  it('overdue sorted before higher-priority today', () => {
    const b = bucket([mk({ id: 'h', deadline: today, priority: 3 }), mk({ id: 'o', deadline: '2026-12-01' })], today)
    expect(b.today.map((t) => t.id)).toEqual(['o', 'h'])
  })
})

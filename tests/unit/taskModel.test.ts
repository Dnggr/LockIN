import { describe, expect, it } from 'vitest'
import {
  bucket, effectivePct, estimateRatio, isOverdue, learningMessage, limitFor, needsSplit, nextOccurrence, suggestTarget, taskDay, validateTask, TITLE_MAX,
  type Task,
} from '../../src/tasks/taskModel'
import { addDays, todayStr } from '../../src/tasks/dates'
import { daysRepeat, repeatLabel, toRepeat } from '../../src/tasks/repeat'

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
        limitMin: 23, pageId: 'p', status: 'done', completedAt: 5, actualMin: 20, reminderAt: new Date(2026, 11, 15, 9).getTime(), title: 'W', priority: 2 }),
      '2026-12-15',
    )!
    expect(n.id).toBe('s_2026-12-21')
    expect(n.data).toMatchObject({
      deadline: '2026-12-22', targetDate: '2026-12-21', status: 'open', completedAt: null, actualMin: null,
      pageId: null, seriesId: 's', deletedAt: null, reminderAt: new Date(2026, 11, 22, 9).getTime(), title: 'W', priority: 2, estimateMin: 30,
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
  const tick = (t: Task): Task => ({ ...nextOccurrence(t, '2027-01-01')!.data, id: 'n', syncedAt: null })
  it('monthly returns to its own day after a short month', () => {
    const jan = mk({ id: 'a', repeat: 'monthly', targetDate: '2027-01-30', deadline: '2027-01-31', estimateMin: 15 })
    const feb = tick(jan)
    expect([feb.targetDate, feb.deadline]).toEqual(['2027-02-28', '2027-02-28'])
    const mar = tick(feb)
    expect([mar.targetDate, mar.deadline]).toEqual(['2027-03-30', '2027-03-31'])
    expect(mar).not.toHaveProperty('monthDays')
    const apr = tick(mar)
    expect([apr.targetDate, apr.deadline]).toEqual(['2027-04-30', '2027-04-30'])
    expect(tick(apr).deadline).toBe('2027-05-31')
  })
  it('monthly follows a date edited after a short month moved it', () => {
    const feb = tick(mk({ id: 'a', repeat: 'monthly', deadline: '2027-01-31', estimateMin: 15 }))
    expect(tick({ ...feb, deadline: '2027-02-10' }).deadline).toBe('2027-03-10')
  })
  it('a task clamped before this existed keeps its current day', () => {
    expect(tick(mk({ id: 'a', repeat: 'monthly', deadline: '2027-02-28', estimateMin: 15 })).deadline).toBe('2027-03-28')
  })
  it('changing the repeat drops the kept day', () => {
    const feb = tick(mk({ id: 'a', repeat: 'monthly', deadline: '2027-01-31', estimateMin: 15 }))
    expect(tick({ ...feb, repeat: 'weekly' })).not.toHaveProperty('monthDays')
  })
  it('a monthly reminder stays the same number of days from the task day', () => {
    const at = (m: number, d: number) => new Date(2027, m, d, 9, 30).getTime()
    const feb = tick(mk({ id: 'a', repeat: 'monthly', deadline: '2027-01-31', estimateMin: 15, reminderAt: at(0, 30) }))
    expect(feb.reminderAt).toBe(at(1, 27))
    expect(tick(feb).reminderAt).toBe(at(2, 30))
  })
  it('undated monthly uses today shifted', () => {
    expect(nextOccurrence(mk({ id: 'a', repeat: 'monthly' }), '2026-01-31')!.id).toBe('a_2026-02-28')
  })
})

describe('more ways to repeat', () => {
  // 2026-12-15 is a Tuesday.
  const next = (repeat: Task['repeat'], targetDate: string, today = targetDate, o: Partial<Task> = {}) => nextOccurrence(mk({ repeat, targetDate, ...o }), today)!.data
  it.each([
    ['on 1,2,3,4,5', '2026-12-18', '2026-12-21'],
    ['on 1,3', '2026-12-15', '2026-12-16'],
    ['on 1,3', '2026-12-16', '2026-12-21'],
    ['on 2', '2026-12-15', '2026-12-22'],
    ['3 days', '2026-12-30', '2027-01-02'],
    ['2 weeks', '2026-12-15', '2026-12-29'],
    ['3 months', '2026-11-30', '2027-02-28'],
    ['yearly', '2026-12-15', '2027-12-15'],
    ['yearly', '2028-02-29', '2029-02-28'],
  ] as const)('%s from %s', (repeat, from, to) => expect(next(repeat, from).targetDate).toBe(to))

  it('29 February comes back in the next leap year', () => {
    let t = mk({ repeat: 'yearly', targetDate: '2028-02-29' })
    for (const day of ['2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']) {
      t = { ...nextOccurrence(t, '2028-01-01')!.data, id: 'n', syncedAt: null }
      expect(t.targetDate).toBe(day)
    }
  })
  it('a task ticked late skips the days that passed, in its own rhythm', () => {
    expect(next('daily', '2026-12-08', '2026-12-15').targetDate).toBe('2026-12-15')
    expect(next('daily', '2026-12-15', '2026-12-15').targetDate).toBe('2026-12-16')
    expect(next('weekly', '2026-11-16', '2026-12-15').targetDate).toBe('2026-12-21')
    expect(next('2 weeks', '2026-11-16', '2026-12-15').targetDate).toBe('2026-12-28')
    expect(next('monthly', '2026-08-31', '2026-12-15').targetDate).toBe('2026-12-31')
  })
  it('the deadline and the reminder keep their distance', () => {
    const at = (d: number) => new Date(2026, 11, d, 9).getTime()
    const n = next('on 1,3', '2026-12-09', '2026-12-15', { deadline: '2026-12-10', reminderAt: at(8) })
    expect([n.targetDate, n.deadline, n.reminderAt]).toEqual(['2026-12-16', '2026-12-17', at(15)])
  })
  it('subtasks come along, not done', () => {
    const n = next('daily', '2026-12-15', '2026-12-15', { subtasks: { a: { title: 'Warm up', done: true, order: 1 } } })
    expect(n.subtasks).toEqual({ a: { title: 'Warm up', done: false, order: 1 } })
    expect(next('daily', '2026-12-15')).not.toHaveProperty('subtasks')
  })
  it('a stored date that is not one does not hang it', () => expect(next('on 1', 'ok', '2026-12-15')).toBeTruthy())
  it('knows a repeat from anything else, and names it', () => {
    for (const bad of ['1 days', '0 weeks', '100 days', 'on ', 'on 7', 'on 1,', 'hourly', 5, null]) expect(toRepeat(bad)).toBe('none')
    expect(['daily', 'on 1,2,3,4,5', 'on 0,1', '2 weeks', 'yearly', 'none'].map((r) => repeatLabel(toRepeat(r)))).toEqual(['Every day', 'Every weekday', 'Every Mon, Sun', 'Every 2 weeks', 'Every year', ''])
    expect(daysRepeat([5, 1, 1])).toBe('on 1,5')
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

describe('bucket time order (Q-5)', () => {
  const today = '2026-12-15'
  const rem = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime()
  it('Upcoming: within a day by reminder time, then priority, then title; no time last', () => {
    const b = bucket([
      mk({ id: 'pm', title: 'Call mom', deadline: '2026-12-16', reminderAt: rem(16, 15) }),
      mk({ id: 'none-hi', title: 'A', deadline: '2026-12-16', priority: 3 }),
      mk({ id: 'am', title: 'Call', deadline: '2026-12-16', reminderAt: rem(16, 8) }),
      mk({ id: 'early', title: 'Call John', deadline: '2026-12-16', reminderAt: rem(16, 7, 30) }),
      mk({ id: 'none-lo', title: 'B', deadline: '2026-12-16' }),
      mk({ id: 'next', title: 'Z', deadline: '2026-12-17', reminderAt: rem(17, 6) }),
    ], today)
    expect(b.upcoming.map((t) => t.id)).toEqual(['early', 'am', 'pm', 'none-hi', 'none-lo', 'next'])
  })
  it('Today: by time, then priority, then title; overdue still first', () => {
    const b = bucket([
      mk({ id: 'late', title: 'b', deadline: today, reminderAt: rem(15, 18) }),
      mk({ id: 'noTime', title: 'a', deadline: today, priority: 3 }),
      mk({ id: 'morning', title: 'z', deadline: today, reminderAt: rem(15, 6) }),
      mk({ id: 'over', title: 'o', deadline: '2026-12-10', reminderAt: rem(10, 20) }),
    ], today)
    expect(b.today.map((t) => t.id)).toEqual(['over', 'morning', 'late', 'noTime'])
  })
})

describe('reminder on another day (Q-5, round 2)', () => {
  it('sorts by time only when the reminder is on the task day', () => {
    const b = bucket([
      mk({ id: 'eve', title: 'A', deadline: '2026-12-16', reminderAt: new Date(2026, 11, 15, 8).getTime() }),
      mk({ id: 'noon', title: 'B', deadline: '2026-12-16', reminderAt: new Date(2026, 11, 16, 12).getTime() }),
    ], '2026-12-15')
    expect(b.upcoming.map((t) => t.id)).toEqual(['noon', 'eve'])
  })
})

describe('R6 reminder shift', () => {
  const at = (y: number, m: number, d: number, h = 9, min = 0) => new Date(y, m, d, h, min).getTime()
  const next = (y: number, m: number, d: number, reminderAt: number, repeat: Task['repeat']) => {
    const deadline = todayStr(new Date(y, m, d))
    return nextOccurrence(mk({ repeat, deadline, reminderAt }), deadline)!.data.reminderAt
  }
  it('daily keeps local clock time across a month end', () => {
    expect(next(2026, 0, 31, at(2026, 0, 31, 9, 30), 'daily')).toBe(at(2026, 1, 1, 9, 30))
  })
  it('weekly +7 days', () => {
    expect(next(2026, 11, 28, at(2026, 11, 28, 8, 15), 'weekly')).toBe(at(2027, 0, 4, 8, 15))
  })
  it('monthly clamps Jan 31 to Feb end', () => {
    expect(next(2027, 0, 31, at(2027, 0, 31), 'monthly')).toBe(at(2027, 1, 28))
    expect(next(2028, 0, 31, at(2028, 0, 31), 'monthly')).toBe(at(2028, 1, 29))
  })
  it('nextOccurrence shifts reminderAt, null stays null', () => {
    const r = at(2026, 11, 15, 9)
    expect(nextOccurrence(mk({ repeat: 'daily', deadline: '2026-12-15', reminderAt: r }), '2026-12-15')!.data.reminderAt)
      .toBe(at(2026, 11, 16, 9))
    expect(nextOccurrence(mk({ repeat: 'daily', deadline: '2026-12-15', reminderAt: null }), '2026-12-15')!.data.reminderAt)
      .toBeNull()
  })
})

describe('learning', () => {
  const done = (i: number, est: number | null, act: number | null, o: Partial<Task> = {}) =>
    mk({ id: `d${i}`, status: 'done', completedAt: i, estimateMin: est, actualMin: act, ...o })
  const five = (act = 14) => Array.from({ length: 5 }, (_, i) => done(i, 10, act))
  it('null below 5 samples', () => expect(estimateRatio(five().slice(0, 4))).toBeNull())
  it('ratio of sums', () => expect(estimateRatio(five())).toBeCloseTo(1.4))
  it('ignores unqualified tasks', () => {
    const junk = [done(10, 10, null), done(11, 10, 0), done(12, null, 5), mk({ id: 'o', status: 'open', estimateMin: 10, actualMin: 99 }),
      done(13, 10, 99, { deletedAt: 1 })]
    expect(estimateRatio([...five().slice(0, 4), ...junk])).toBeNull()
    expect(estimateRatio([...five(), ...junk])).toBeCloseTo(1.4)
  })
  it('only the 20 most recent by completedAt', () => {
    const old = Array.from({ length: 10 }, (_, i) => done(i, 10, 100))
    const recent = Array.from({ length: 20 }, (_, i) => done(100 + i, 10, 10))
    expect(estimateRatio([...old, ...recent])).toBe(1)
  })
  it('effectivePct', () => {
    expect(effectivePct(75, 1.4)).toBe(100)
    expect(effectivePct(75, 1.1)).toBe(75)
    expect(effectivePct(50, null)).toBe(50)
  })
  it('learningMessage', () => {
    expect(learningMessage(1.4)).toBe('Your tasks usually take 1.4x your estimate.')
    expect(learningMessage(1.1)).toBeNull()
    expect(learningMessage(null)).toBeNull()
  })
})

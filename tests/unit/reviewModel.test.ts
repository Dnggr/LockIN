import { describe, expect, it } from 'vitest'
import { weekRange, weekStats } from '../../src/review/reviewModel'
import type { Task } from '../../src/tasks/taskModel'
import type { HealthDay } from '../../src/health/healthModel'
import type { Habit } from '../../src/motivation/motivationModel'

const at = (d: string, h = 12) => { const [y, m, day] = d.split('-').map(Number); return new Date(y, m - 1, day, h).getTime() }
const task = (id: string, p: Partial<Task> = {}): Task => ({
  id, title: id, notes: '', priority: 0, deadline: null, targetDate: null, estimateMin: null, limitMin: null,
  actualMin: null, status: 'open', reminderAt: null, repeat: 'none', pageId: null, seriesId: null,
  completedAt: null, updatedAt: 0, syncedAt: null, deletedAt: null, ...p,
})
const day = (date: string, p: Partial<HealthDay> = {}): HealthDay => ({
  date, water: 0, sleepStart: null, sleepEnd: null, exercise: [], mood: null, moodNote: '', updatedAt: 0, ...p,
})
const base = { date: '2026-12-16', today: '2026-12-17', weekStart: 1 as const, waterGoal: 8, tasks: [], sessions: [], health: [], habits: [] }

describe('weekRange', () => {
  it('crosses a month and year end for both week starts', () => {
    expect(weekRange('2026-12-31', 1)).toEqual({ start: '2026-12-28', end: '2027-01-03' })
    expect(weekRange('2026-12-31', 0)).toEqual({ start: '2026-12-27', end: '2027-01-02' })
  })
  it('puts a Sunday in the week that began the previous Monday', () => {
    expect(weekRange('2026-12-20', 1)).toEqual({ start: '2026-12-14', end: '2026-12-20' })
  })
})

describe('weekStats', () => {
  it('counts done, missed, focus, estimates, health and streaks', () => {
    const habit: Habit = { id: 'h', name: 'Read', days: [0, 1, 2, 3, 4, 5, 6], checkins: { '2026-12-16': true, '2026-12-17': true }, createdAt: at('2026-12-10'), deletedAt: null }
    const s = weekStats({
      ...base,
      tasks: [
        task('d1', { status: 'done', completedAt: at('2026-12-15'), estimateMin: 30, actualMin: 40 }),
        task('d2', { status: 'done', completedAt: at('2026-12-16'), estimateMin: 60, actualMin: null }),
        task('dOut', { status: 'done', completedAt: at('2026-12-13'), estimateMin: 99, actualMin: 99 }),
        task('dTrash', { status: 'done', completedAt: at('2026-12-15'), deletedAt: 1 }),
        task('m1', { targetDate: '2026-12-15' }),
        task('m2', { deadline: '2026-12-16' }),
        task('future', { targetDate: '2026-12-18' }),
        task('today', { targetDate: '2026-12-17' }),
        task('prevWeek', { targetDate: '2026-12-10' }),
      ],
      sessions: [
        { id: 's1', taskId: null, startedAt: at('2026-12-14'), endedAt: 0, minutes: 25 },
        { id: 's2', taskId: null, startedAt: at('2026-12-20'), endedAt: 0, minutes: 50 },
        { id: 's3', taskId: null, startedAt: at('2026-12-21'), endedAt: 0, minutes: 99 },
      ],
      health: [
        day('2026-12-14', { water: 6, sleepStart: '23:00', sleepEnd: '07:00', mood: 4 }),
        day('2026-12-15', { water: 8, sleepStart: '00:00', sleepEnd: '07:30', mood: 3 }),
        day('2026-12-16', { water: 0 }),
        day('2026-12-30', { water: 20, mood: 1 }),
      ],
      habits: [habit, { ...habit, id: 'x', name: 'Gone', deletedAt: 1 }],
    })
    expect(s).toMatchObject({ start: '2026-12-14', end: '2026-12-20', done: 2, missed: 2, focusMin: 75, estimateMin: 30, actualMin: 40, waterGoal: 8 })
    expect(s.doneTasks.map((t) => t.id)).toEqual(['d1', 'd2'])
    expect(s.missedTasks.map((t) => t.id)).toEqual(['m1', 'm2'])
    expect(s.avgSleep).toBe(7.75) // (8 + 7.5) / 2
    expect(s.avgWater).toBe(7) // (6 + 8) / 2 logged days
    expect(s.avgMood).toBe(3.5)
    expect(s.streaks).toEqual([{ name: 'Read', days: 2 }]) // current week: counted on today
  })

  it('counts streaks on the last day of a past week', () => {
    const habit: Habit = { id: 'h', name: 'Read', days: [0, 1, 2, 3, 4, 5, 6], checkins: { '2026-12-19': true, '2026-12-20': true }, createdAt: at('2026-12-10'), deletedAt: null }
    const s = weekStats({ ...base, today: '2026-12-30', habits: [habit] })
    expect(s.streaks).toEqual([{ name: 'Read', days: 2 }])
  })

  it('gives zeros and nulls for an empty week, never NaN', () => {
    const s = weekStats(base)
    expect(s).toEqual({ start: '2026-12-14', end: '2026-12-20', done: 0, missed: 0, doneTasks: [], missedTasks: [], focusMin: 0, estimateMin: 0, actualMin: 0, avgSleep: null, avgWater: null, waterGoal: 8, avgMood: null, streaks: [] })
  })
})

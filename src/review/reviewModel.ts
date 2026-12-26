import type { FocusSession } from '../focus/focusStore'
import { sleepHours, type HealthDay } from '../health/healthModel'
import { streak, type Habit } from '../motivation/motivationModel'
import { todayStr, weekDays, type DateStr } from '../tasks/dates'
import { taskDay, type Task } from '../tasks/taskModel'

export function weekRange(date: DateStr, weekStart: 0 | 1): { start: DateStr; end: DateStr } {
  const days = weekDays(date, weekStart)
  return { start: days[0], end: days[6] }
}

export interface WeekStats {
  start: DateStr
  end: DateStr
  done: number
  missed: number
  /** The tasks behind the two counts: done in the order they were done, missed by day. */
  doneTasks: { id: string; title: string }[]
  missedTasks: { id: string; title: string }[]
  focusMin: number
  estimateMin: number
  actualMin: number
  avgSleep: number | null
  avgWater: number | null
  waterGoal: number
  avgMood: number | null
  streaks: { name: string; days: number }[]
}

const brief = (t: Task) => ({ id: t.id, title: t.title })
const mean = (xs: number[]): number | null => (xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0) / xs.length)
const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0)

export function weekStats(input: {
  date: DateStr
  today: DateStr
  weekStart: 0 | 1
  waterGoal: number
  tasks: Task[]
  sessions: FocusSession[]
  health: HealthDay[]
  habits: Habit[]
}): WeekStats {
  const { start, end } = weekRange(input.date, input.weekStart)
  const inWeek = (d: DateStr) => d >= start && d <= end
  const live = input.tasks.filter((t) => t.deletedAt === null)
  const done = live.filter((t) => t.status === 'done' && t.completedAt !== null && inWeek(todayStr(new Date(t.completedAt))))
  const missed = live.filter((t) => {
    const day = taskDay(t)
    return t.status === 'open' && day !== null && inWeek(day) && day < input.today
  })
  const both = done.filter((t) => t.estimateMin !== null && t.actualMin !== null)
  const days = input.health.filter((d) => inWeek(d.date))
  const logged = days.filter((d) => d.water > 0)
  const streakDay = input.today < end ? input.today : end
  return {
    start,
    end,
    done: done.length,
    missed: missed.length,
    doneTasks: [...done].sort((a, b) => (a.completedAt as number) - (b.completedAt as number)).map(brief),
    missedTasks: [...missed].sort((a, b) => (taskDay(a) as string).localeCompare(taskDay(b) as string)).map(brief),
    focusMin: sum(input.sessions.filter((s) => inWeek(todayStr(new Date(s.startedAt)))).map((s) => s.minutes)),
    estimateMin: sum(both.map((t) => t.estimateMin as number)),
    actualMin: sum(both.map((t) => t.actualMin as number)),
    avgSleep: mean(days.map((d) => sleepHours(d.sleepStart, d.sleepEnd)).filter((h): h is number => h !== null)),
    avgWater: mean(logged.map((d) => d.water)),
    waterGoal: input.waterGoal,
    avgMood: mean(days.map((d) => d.mood).filter((m): m is NonNullable<typeof m> => m !== null)),
    streaks: input.habits.filter((h) => h.deletedAt === null).map((h) => ({ name: h.name, days: streak(h, streakDay) })),
  }
}

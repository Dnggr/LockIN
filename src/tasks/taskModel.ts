import type { Timestamp } from 'firebase/firestore'
import { addDays, daysBetween, todayStr, type DateStr } from './dates'
import { nextDay, ruleOf, type Repeat } from './repeat'

export type { Repeat }

export interface Task {
  id: string
  title: string
  notes: string
  priority: 0 | 1 | 2 | 3
  deadline: DateStr | null
  targetDate: DateStr | null
  estimateMin: number | null
  limitMin: number | null
  actualMin: number | null
  status: 'open' | 'done'
  reminderAt: number | null
  repeat: Repeat
  pageId: string | null
  seriesId: string | null
  completedAt: number | null
  updatedAt: number
  syncedAt: Timestamp | null
  deletedAt: number | null
  /** Set when Undo on a repeating task trashed the next occurrence it had made: hidden from Trash, and a later tick may make it again. */
  undoTrashed?: boolean
  subtasks?: Subtasks
  /** 'HH:MM' on its day: planned on the calendar's hour grid, as long as its estimate. */
  startTime?: string | null
  /** Monthly and yearly repeats: the day of month a date had before a short month moved it earlier. */
  monthDays?: MonthDays
}

export interface Subtask { title: string; done: boolean; order: number }
/** By id, not a list: ticking one on the phone and adding one on the PC both stay after a sync. */
export type Subtasks = Record<string, Subtask>
export const MAX_SUBTASKS = 100

export const subtaskList = (t: Pick<Task, 'subtasks'>): (Subtask & { id: string })[] =>
  Object.entries(t.subtasks ?? {}).map(([id, s]) => ({ id, ...s })).sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))

/** `on` is the clamped date the wanted `day` belongs to: once that date is edited, the note no longer applies. */
export interface MonthDay { day: number; on: DateStr }
export type MonthDays = Partial<Record<'deadline' | 'targetDate', MonthDay>>

export const TITLE_MAX = 1000

export function taskDay(t: Pick<Task, 'targetDate' | 'deadline'>): DateStr | null {
  return t.targetDate ?? t.deadline
}

export function limitFor(estimateMin: number, pct: 50 | 75 | 100): number {
  return Math.round((estimateMin * pct) / 100)
}

export function suggestTarget(today: DateStr, deadline: DateStr): DateStr | null {
  const days = daysBetween(today, deadline)
  return days > 2 ? addDays(today, Math.floor(days / 2)) : null
}

export function needsSplit(estimateMin: number | null): boolean {
  return estimateMin !== null && estimateMin > 90
}

export function validateTask(t: Pick<Task, 'title' | 'deadline' | 'targetDate' | 'estimateMin'>): string | null {
  if (t.title.trim() === '') return 'Title is required.'
  if ((t.deadline !== null || t.targetDate !== null) && t.estimateMin === null) {
    return 'How long should this take? Dated tasks need an estimate.'
  }
  if (t.deadline !== null && t.targetDate !== null && t.targetDate > t.deadline) {
    return 'Target date must be on or before the deadline.'
  }
  return null
}

export function isOverdue(t: Task, today: DateStr): boolean {
  const day = taskDay(t)
  return t.status === 'open' && day !== null && day < today
}

/** The same clock time, `days` calendar days later (or earlier). */
export function shiftReminderDays(reminderAt: number, days: number): number {
  const d = new Date(reminderAt)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds()).getTime()
}

/**
 * Moving a task from one day to another moves its reminder by the same number of days (Q-4).
 * A task with no day before keeps its reminder as set.
 */
export function reminderAfterMove(reminderAt: number | null, from: DateStr | null, to: DateStr | null, now = Date.now()): number | null {
  if (reminderAt === null || from === null || to === null || from === to) return reminderAt
  const moved = shiftReminderDays(reminderAt, daysBetween(from, to))
  // An earlier day must not leave a reminder that can never fire: it is cleared (callers say so).
  return moved > now ? moved : null
}

export const REMINDER_CLEARED = 'Reminder cleared: it would be in the past.'

/** The reminder's time of day, only when it falls on the task's own day (a night-before reminder says nothing about the day). */
export function reminderOnDay(t: Pick<Task, 'reminderAt' | 'targetDate' | 'deadline'>): number | null {
  if (t.reminderAt === null) return null
  return todayStr(new Date(t.reminderAt)) === taskDay(t) ? t.reminderAt : null
}

/** Within one day (Q-5): reminder time of day first (no time last), then priority, then title. */
export function byTimePriorityTitle(a: Task, b: Task): number {
  const key = (t: Task) => {
    const at = reminderOnDay(t)
    return at === null ? Infinity : new Date(at).getHours() * 60 + new Date(at).getMinutes()
  }
  const ka = key(a)
  const kb = key(b)
  return (ka === kb ? 0 : ka < kb ? -1 : 1) || b.priority - a.priority || a.title.localeCompare(b.title)
}

const LEARN_WINDOW = 20
const LEARN_MIN_SAMPLES = 5
const LEARN_THRESHOLD = 1.2

export function estimateRatio(tasks: Task[]): number | null {
  const sample = tasks
    .filter((t) => t.status === 'done' && t.deletedAt === null && (t.estimateMin ?? 0) > 0 && (t.actualMin ?? 0) > 0)
    .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0))
    .slice(0, LEARN_WINDOW)
  if (sample.length < LEARN_MIN_SAMPLES) return null
  const est = sample.reduce((n, t) => n + (t.estimateMin as number), 0)
  const act = sample.reduce((n, t) => n + (t.actualMin as number), 0)
  return act / est
}

export function effectivePct(pct: 50 | 75 | 100, ratio: number | null): 50 | 75 | 100 {
  return ratio !== null && ratio >= LEARN_THRESHOLD ? 100 : pct
}

export function learningMessage(ratio: number | null): string | null {
  return ratio !== null && ratio >= LEARN_THRESHOLD ? `Your tasks usually take ${ratio.toFixed(1)}x your estimate.` : null
}

/**
 * The task's next occurrence. Days it has passed while the task was late are left out: a daily task ticked
 * a week late comes back once, today, not seven times.
 */
export function nextOccurrence(t: Task, today: DateStr): { id: string; data: Omit<Task, 'id' | 'syncedAt'> } | null {
  const rule = ruleOf(t.repeat)
  if (rule === null) return null
  const from = taskDay(t)
  let { deadline, targetDate } = t
  let monthDays: MonthDays = t.monthDays ?? {}
  let day = from ?? nextDay(today, rule).date
  if (from !== null) {
    let before: DateStr
    do {
      before = day
      const kept = monthDays
      monthDays = {}
      const step = (field: 'deadline' | 'targetDate', d: DateStr) => {
        const { date, short } = nextDay(d, rule, kept[field]?.on === d ? kept[field].day : undefined)
        if (short !== null) monthDays[field] = { day: short, on: date }
        return date
      }
      if (rule.unit === 'month' || rule.unit === 'year') {
        targetDate = targetDate && step('targetDate', targetDate)
        deadline = deadline && step('deadline', deadline)
      } else {
        // The task's own day decides; the deadline of one with a target keeps its distance.
        const days = daysBetween(day, nextDay(day, rule).date)
        targetDate = targetDate && addDays(targetDate, days)
        deadline = deadline && addDays(deadline, days)
      }
      day = (targetDate ?? deadline) as DateStr
      // A stored date that is not one never moves on: stop there.
    } while (day < today && day > before)
  } else {
    monthDays = {}
  }
  const seriesId = t.seriesId ?? t.id
  const { id: _id, syncedAt: _s, monthDays: _m, ...rest } = t
  return {
    id: `${seriesId}_${day}`,
    data: {
      ...rest,
      deadline,
      targetDate,
      seriesId,
      status: 'open',
      completedAt: null,
      actualMin: null,
      ...(t.subtasks ? { subtasks: Object.fromEntries(Object.entries(t.subtasks).map(([id, s]) => [id, { ...s, done: false }])) } : {}),
      pageId: null,
      // It keeps its distance to the task's day, so it follows the day through short months.
      reminderAt: t.reminderAt === null ? null : shiftReminderDays(t.reminderAt, daysBetween(from ?? today, day)),
      deletedAt: null,
      ...(Object.keys(monthDays).length > 0 ? { monthDays } : {}),
    },
  }
}

export function bucket(tasks: Task[], today: DateStr): { today: Task[]; upcoming: Task[]; noDate: Task[]; done: Task[] } {
  const live = tasks.filter((t) => t.deletedAt === null)
  const open = live.filter((t) => t.status === 'open')
  const day = (t: Task) => taskDay(t) as string
  return {
    today: open
      .filter((t) => taskDay(t) !== null && day(t) <= today)
      .sort((a, b) => {
        const ao = day(a) < today ? 0 : 1
        const bo = day(b) < today ? 0 : 1
        // Overdue tasks keep priority order; today's go by time first (Q-5).
        return ao - bo || (ao === 0 ? b.priority - a.priority || a.title.localeCompare(b.title) : byTimePriorityTitle(a, b))
      }),
    upcoming: open
      .filter((t) => taskDay(t) !== null && day(t) > today)
      .sort((a, b) => (day(a) < day(b) ? -1 : day(a) > day(b) ? 1 : 0) || byTimePriorityTitle(a, b)),
    noDate: open
      .filter((t) => taskDay(t) === null)
      .sort((a, b) => b.priority - a.priority || b.updatedAt - a.updatedAt),
    done: live.filter((t) => t.status === 'done').sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0)),
  }
}

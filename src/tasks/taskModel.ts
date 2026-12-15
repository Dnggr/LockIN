import type { Timestamp } from 'firebase/firestore'
import { addDays, addMonthsClamped, daysBetween, type DateStr } from './dates'

export type Repeat = 'none' | 'daily' | 'weekly' | 'monthly'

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
}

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

const shifters: Record<Exclude<Repeat, 'none'>, (d: DateStr) => DateStr> = {
  daily: (d) => addDays(d, 1),
  weekly: (d) => addDays(d, 7),
  monthly: (d) => addMonthsClamped(d, 1),
}

export function nextOccurrence(t: Task, today: DateStr): { id: string; data: Omit<Task, 'id' | 'syncedAt'> } | null {
  if (t.repeat === 'none') return null
  const shift = shifters[t.repeat]
  const deadline = t.deadline === null ? null : shift(t.deadline)
  const targetDate = t.targetDate === null ? null : shift(t.targetDate)
  const seriesId = t.seriesId ?? t.id
  const day = targetDate ?? deadline ?? shift(today)
  const { id: _id, syncedAt: _s, ...rest } = t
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
      pageId: null,
      reminderAt: null,
      deletedAt: null,
    },
  }
}

export function bucket(tasks: Task[], today: DateStr): { today: Task[]; upcoming: Task[]; noDate: Task[]; done: Task[] } {
  const live = tasks.filter((t) => t.deletedAt === null)
  const open = live.filter((t) => t.status === 'open')
  const day = (t: Task) => taskDay(t) as string
  const byTitle = (a: Task, b: Task) => a.title.localeCompare(b.title)
  return {
    today: open
      .filter((t) => taskDay(t) !== null && day(t) <= today)
      .sort((a, b) => {
        const ao = day(a) < today ? 0 : 1
        const bo = day(b) < today ? 0 : 1
        return ao - bo || b.priority - a.priority || byTitle(a, b)
      }),
    upcoming: open
      .filter((t) => taskDay(t) !== null && day(t) > today)
      .sort((a, b) => (day(a) < day(b) ? -1 : day(a) > day(b) ? 1 : 0) || b.priority - a.priority),
    noDate: open
      .filter((t) => taskDay(t) === null)
      .sort((a, b) => b.priority - a.priority || b.updatedAt - a.updatedAt),
    done: live.filter((t) => t.status === 'done').sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0)),
  }
}

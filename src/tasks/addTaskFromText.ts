import { createTask } from './tasksRepo'
import { todayStr, type DateStr } from './dates'
import { futureReminder, QUICK_ESTIMATE_MIN, quickParse } from './quickParse'
import { useTasksStore } from './tasksStore'

export type Landed = 'today' | 'upcoming' | 'nodate'

/**
 * The one way a typed line becomes a task (Tasks page and global capture). A parsed date gets the
 * default estimate, and a parsed time sets a reminder only if that moment is still ahead.
 * `parse: false` keeps the text exactly as typed (the user dismissed the detected date).
 * Not awaited: the write is local-first.
 */
export function addTaskFromText(text: string, opts: { parse?: boolean; now?: Date } = {}): { title: string; landed: Landed; date: DateStr | null } {
  const typed = text.trim()
  const now = opts.now ?? new Date()
  const ctx = useTasksStore.getState().ctx()
  const found = opts.parse === false ? null : quickParse(typed, now)
  if (found?.date) {
    const reminderAt = found.time ? futureReminder(found.date, found.time, now.getTime()) : null
    createTask(ctx, {
      title: found.title,
      targetDate: found.date,
      estimateMin: QUICK_ESTIMATE_MIN,
      ...(reminderAt !== null ? { reminderAt } : {}),
    })
    const today: DateStr = todayStr(now)
    return { title: found.title, landed: found.date <= today ? 'today' : 'upcoming', date: found.date }
  }
  createTask(ctx, { title: typed })
  return { title: typed, landed: 'nodate', date: null }
}

import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { usePrefsStore } from '../settings/prefsStore'
import { addDays, addMonthsClamped, monthGrid, weekDays, type DateStr } from '../tasks/dates'
import { showToast } from '../ui/toast'
import { byTimePriorityTitle, REMINDER_CLEARED, taskDay, type Task } from '../tasks/taskModel'
import { updateTask } from '../tasks/tasksRepo'
import { useTasksStore } from '../tasks/tasksStore'
import { useToday } from '../tasks/useToday'
import type { DayEntry } from './DayCell'
import { localDate } from './DayCell'
import { MonthGrid } from './MonthGrid'
import { rescheduleTo } from './reschedule'
import { WeekList } from './WeekList'

type View = 'month' | 'week'

const validDay = (d: string | null): d is DateStr => d !== null && /^\d{4}-\d{2}-\d{2}$/.test(d) && addDays(d, 0) === d

const btn =
  'rounded border border-neutral-300 px-2.5 py-1 text-sm hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'

export function CalendarView() {
  const [search, setSearch] = useSearchParams()
  const today = useToday()
  const weekStart = usePrefsStore((s) => s.prefs.weekStart)
  const tasks = useTasksStore((s) => s.tasks)
  // M15: the month grid is too cramped for a phone, so the week list is the phone's default.
  const [phone] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 767px)').matches)
  const asked = search.get('view')
  const view: View = asked === 'week' || (asked !== 'month' && phone) ? 'week' : 'month'
  const focused = validDay(search.get('d')) ? (search.get('d') as DateStr) : today
  const [dragging, setDragging] = useState<Task | null>(null)

  const go = (next: { view?: View; d?: DateStr }) =>
    setSearch({ view: next.view ?? view, d: next.d ?? focused }, { replace: true })

  const entries = useMemo(() => {
    const map = new Map<DateStr, DayEntry>()
    const at = (d: DateStr) => {
      let e = map.get(d)
      if (!e) map.set(d, (e = { tasks: [], deadlines: [] }))
      return e
    }
    for (const t of tasks) {
      if (t.deletedAt !== null) continue
      const day = taskDay(t)
      if (day !== null) at(day).tasks.push(t)
      if (t.targetDate !== null && t.deadline !== null && t.deadline !== t.targetDate) at(t.deadline).deadlines.push(t)
    }
    for (const e of map.values()) {
      e.tasks.sort(byTimePriorityTitle)
      e.deadlines.sort(byTimePriorityTitle)
    }
    return map
  }, [tasks])

  // Taps still open the chip: dragging starts only after 5 px (mouse) or a 250 ms press (touch).
  // MouseSensor, not PointerSensor: PointerSensor also claims touch pointerdowns and would shadow TouchSensor.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
  )

  const onDragStart = (e: DragStartEvent) => setDragging(tasks.find((t) => t.id === e.active.id) ?? null)
  const onDragEnd = (e: DragEndEvent) => {
    setDragging(null)
    if (!e.over) return
    const task = tasks.find((t) => t.id === e.active.id)
    const day = String(e.over.id)
    if (!task || day === taskDay(task)) return
    const patch = rescheduleTo(task, day)
    updateTask(useTasksStore.getState().ctx(), task.id, patch)
    if (task.reminderAt !== null && patch.reminderAt === null) showToast(REMINDER_CLEARED)
  }

  const step = (n: 1 | -1) => go({ d: view === 'month' ? addMonthsClamped(focused, n) : addDays(focused, 7 * n) })
  const fd = localDate(focused)
  const title =
    view === 'month'
      ? fd.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
      : (() => {
          const days = weekDays(focused, weekStart)
          const fmt = (d: DateStr) => localDate(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
          return `${fmt(days[0])} to ${fmt(days[6])}`
        })()

  return (
    <div className="mx-auto max-w-6xl px-3 py-6 md:px-6">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className="mr-2 text-2xl font-bold">Calendar</h1>
        <div role="group" aria-label="View" className="flex gap-1">
          {(['month', 'week'] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => go({ view: v })}
              className={`${btn} ${view === v ? 'border-blue-600 bg-blue-50 dark:bg-blue-950' : ''}`}
            >
              {v === 'month' ? 'Month' : 'Week'}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-1">
          <button type="button" aria-label={view === 'month' ? 'Previous month' : 'Previous week'} onClick={() => step(-1)} className={btn}>‹</button>
          <button type="button" onClick={() => go({ d: today })} className={btn}>Today</button>
          <button type="button" aria-label={view === 'month' ? 'Next month' : 'Next week'} onClick={() => step(1)} className={btn}>›</button>
        </div>
      </div>
      <h2 aria-live="polite" className="mb-2 text-lg font-medium">{title}</h2>
      <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragging(null)}>
        {view === 'month' ? (
          <MonthGrid
            grid={monthGrid(fd.getFullYear(), fd.getMonth(), weekStart)}
            month0={fd.getMonth()}
            entries={entries}
            today={today}
            onMore={(d) => go({ view: 'week', d })}
          />
        ) : (
          <WeekList days={weekDays(focused, weekStart)} entries={entries} today={today} />
        )}
        <DragOverlay>
          {dragging && (
            <div className="truncate rounded bg-blue-200 px-1.5 py-0.5 text-xs text-blue-950 shadow dark:bg-blue-900 dark:text-blue-50">
              {dragging.title}
            </div>
          )}
        </DragOverlay>
      </DndContext>
    </div>
  )
}

import { useDraggable, useDroppable } from '@dnd-kit/core'
import { Link, useNavigate } from 'react-router'
import type { DateStr } from '../tasks/dates'
import { timeLabel } from '../reminders/reminderLabel'
import { reminderOnDay, type Task } from '../tasks/taskModel'

export interface DayEntry {
  tasks: Task[]
  /** Tasks whose target is elsewhere but whose deadline is this day. */
  deadlines: Task[]
}

export const localDate = (d: DateStr) => {
  const [y, m, day] = d.split('-').map(Number)
  return new Date(y, m - 1, day)
}

export function TaskChip({ task }: { task: Task }) {
  const navigate = useNavigate()
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: task.id })
  return (
    <button
      type="button"
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={() => navigate(`/tasks/${task.id}`)}
      // manipulation: taps and long-press drag work, and the page still scrolls when a swipe starts on a chip.
      className={`block w-full touch-manipulation truncate rounded bg-blue-100 px-1.5 py-0.5 text-left text-xs text-blue-900 dark:bg-blue-950 dark:text-blue-100 ${
        task.status === 'done' ? 'line-through opacity-60' : ''
      } ${isDragging ? 'opacity-30' : ''}`}
    >
      {reminderOnDay(task) !== null && task.status !== 'done' && <span className="mr-1 text-blue-700 dark:text-blue-300">{timeLabel(task.reminderAt as number)}</span>}
      {task.title}
    </button>
  )
}

export function DayCell({
  day,
  entry,
  today,
  dimmed = false,
  limit = Infinity,
  onMore,
  label,
  compact = false,
}: {
  day: DateStr
  entry: DayEntry
  today: DateStr
  dimmed?: boolean
  /** Chips shown before "+N more". */
  limit?: number
  onMore?: (day: DateStr) => void
  label?: string
  /** On a phone: no taller than what is on it. */
  compact?: boolean
}) {
  const { setNodeRef, isOver } = useDroppable({ id: day })
  const isToday = day === today
  const shown = entry.tasks.slice(0, limit)
  const more = entry.tasks.length - shown.length
  return (
    <div
      ref={setNodeRef}
      data-day={day}
      className={`${compact ? 'min-h-12 md:min-h-20' : 'min-h-20'} min-w-0 border border-neutral-200 p-1 dark:border-neutral-800 ${dimmed ? 'opacity-50' : ''} ${
        isOver ? 'bg-blue-50 dark:bg-blue-950/40' : ''
      }`}
    >
      <div className="mb-1 flex items-center justify-between gap-1 text-xs">
        <span
          aria-current={isToday ? 'date' : undefined}
          className={isToday ? 'rounded bg-blue-600 px-1.5 py-0.5 font-semibold text-white' : 'text-neutral-600 dark:text-neutral-400'}
        >
          {label ?? localDate(day).getDate()}
        </span>
        <Link
          to={`/tasks/new?deadline=${day}`}
          aria-label={`Add task on ${day}`}
          className={`rounded text-neutral-500 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-200 ${compact ? '-m-1 flex h-9 w-11 items-center justify-center text-base md:m-0 md:block md:h-auto md:w-auto md:px-1.5 md:text-xs' : 'px-1.5'}`}
        >
          +
        </Link>
      </div>
      <div className="space-y-1">
        {shown.map((t) => <TaskChip key={t.id} task={t} />)}
        {more > 0 && onMore && (
          <button type="button" onClick={() => onMore(day)} className="text-xs text-blue-600 hover:underline dark:text-blue-400">
            +{more} more
          </button>
        )}
        {entry.deadlines.map((t) => (
          <Link
            key={t.id}
            to={`/tasks/${t.id}`}
            className={`block truncate text-xs text-amber-700 dark:text-amber-400 ${t.status === 'done' ? 'line-through opacity-60' : ''}`}
          >
            ⚑ deadline <span className="text-neutral-500">{t.title}</span>
          </Link>
        ))}
      </div>
    </div>
  )
}

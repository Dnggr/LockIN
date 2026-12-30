import { useState } from 'react'
import { Link } from 'react-router'
import { StartButton } from '../focus/StartButton'
import { endTimerFor } from '../focus/timerStore'
import { usePagesStore } from '../notes/pagesStore'
import { reminderLabel } from '../reminders/reminderLabel'
import { addDays, todayStr, type DateStr } from './dates'
import { showToast } from '../ui/toast'
import { celebrateTask } from './celebrateTask'
import { markJustDone, unmarkJustDone } from './DoneGhost'
import { patchSubtask, setTaskDone, trashUndoneNext } from './tasksRepo'
import { useTasksStore } from './tasksStore'
import { repeatLabel } from './repeat'
import { isOverdue, nextOccurrence, subtaskList, taskDay, type Task } from './taskModel'

export const PRIORITY_NAMES = ['None', 'Low', 'Medium', 'High'] as const
const PRIORITY_DOT = ['', 'bg-sky-500', 'bg-amber-500', 'bg-red-500']

/** 'Today', 'Tomorrow', 'Yesterday' or a short local date like 'Dec 24'. */
export function dayLabel(day: DateStr, today: DateStr): string {
  if (day === today) return 'Today'
  if (day === addDays(today, 1)) return 'Tomorrow'
  if (day === addDays(today, -1)) return 'Yesterday'
  const [y, m, d] = day.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  const sameYear = day.slice(0, 4) === today.slice(0, 4)
  return date.toLocaleDateString(undefined, sameYear ? { month: 'short', day: 'numeric' } : { year: 'numeric', month: 'short', day: 'numeric' })
}

export function estimateChip(t: Pick<Task, 'estimateMin' | 'limitMin'>): string | null {
  if (t.estimateMin === null) return null
  return t.limitMin === null ? `${t.estimateMin} min` : `${t.estimateMin} → ${t.limitMin} min`
}

/** The box that was just ticked, in a list or in a note. */
const tickedBox = (id: string): Element | null =>
  document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'checkbox'
    ? document.activeElement
    : document.querySelector(`li[data-task-id="${CSS.escape(id)}"] input`)

/**
 * Ticks or unticks. Every id the store holds, trashed included, guards the next repeat (R1).
 * Ticking the task a timer runs for ends that timer as Stop does (F2b): the time is kept.
 */
export function toggleDone(task: Task, done: boolean): void {
  if (done) {
    celebrateTask(task, useTasksStore.getState().tasks, tickedBox(task.id))
    endTimerFor(task.id)
    markJustDone(task.id)
  }
  const { tasks, ctx } = useTasksStore.getState()
  const ids = new Set(tasks.map((t) => t.id))
  // A next occurrence that an Undo trashed (marked in its doc) counts as absent, so this tick writes it fresh.
  if (done) for (const t of tasks) if (t.undoTrashed && t.deletedAt !== null) ids.delete(t.id)
  setTaskDone(ctx(), task, done, ids)
  if (!done) return
  // Undo (Q-6) reopens the task, and trashes the next repeat this tick made, if it made one.
  const next = nextOccurrence(task, todayStr())
  const madeNext = next !== null && !ids.has(next.id) ? next.id : null
  showToast('Task done', {
    action: {
      label: 'Undo',
      run: () => {
        unmarkJustDone(task.id)
        const s = useTasksStore.getState()
        setTaskDone(s.ctx(), task, false, new Set(s.tasks.map((t) => t.id)))
        if (madeNext !== null) trashUndoneNext(s.ctx(), madeNext)
      },
    },
  })
}

/** "Open note" for a live page, "Note is in Trash" for a trashed one, nothing for an unknown one. */
export function NoteLink({ pageId }: { pageId: string }) {
  const page = usePagesStore((s) => s.pages.find((p) => p.id === pageId))
  if (!page) return null
  if (page.deletedAt !== null) return <span className="text-xs text-neutral-500">Note is in Trash</span>
  return (
    <Link to={`/page/${pageId}`} className="text-xs text-blue-600 hover:underline dark:text-blue-400">
      Open note
    </Link>
  )
}

/** The label around the box is only a bigger place to press. */
export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange(checked: boolean): void }) {
  return (
    <label className="-m-2.5 flex shrink-0 cursor-pointer p-2.5">
      <input type="checkbox" aria-label={label} checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 cursor-pointer" />
    </label>
  )
}

/** `hideDay`: the heading above says it. `replaceState`: open the task in place of the current entry (an editor is already open). */
export function TaskRow({ task, today, href, replaceState, hideDay = false }: { task: Task; today: DateStr; href: string; replaceState?: object; hideDay?: boolean }) {
  const done = task.status === 'done'
  const day = taskDay(task)
  const overdue = isOverdue(task, today)
  const subtasks = subtaskList(task)
  const [open, setOpen] = useState(false)
  const chip = estimateChip(task)
  const actual = done && task.actualMin !== null && task.actualMin > 0 ? `actual ${task.actualMin} min` : null
  return (
    <li aria-label={task.title} data-task-id={task.id} className="@container flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
      <Check label={`Done: ${task.title}`} checked={done} onChange={(on) => toggleDone(task, on)} />
      {task.priority > 0 && (
        <span
          aria-label={`Priority: ${PRIORITY_NAMES[task.priority]}`}
          className={`size-2 shrink-0 rounded-full ${PRIORITY_DOT[task.priority]}`}
        />
      )}
      <Link
        to={href}
        replace={replaceState !== undefined}
        state={replaceState}
        className={`min-w-32 flex-1 truncate hover:underline ${done ? 'text-neutral-500 line-through' : ''} ${task.title ? '' : 'italic'}`}
      >
        {task.title || 'Untitled'}
      </Link>
      {/* Narrow row (phone, or a half-width column): title and Start keep the first line, the meta wraps onto its own. */}
      <span className="order-last flex basis-full flex-wrap items-center gap-x-3 gap-y-1 pl-7 empty:hidden @xl:contents">
      {task.pageId && <NoteLink pageId={task.pageId} />}
      {subtasks.length > 0 && (
        <button
          type="button"
          aria-expanded={open}
          aria-label={`Subtasks: ${subtasks.filter((s) => s.done).length} of ${subtasks.length} done`}
          onClick={() => setOpen(!open)}
          className="-my-1 shrink-0 rounded py-1 text-xs text-neutral-600 hover:text-neutral-900 dark:text-neutral-300 dark:hover:text-white"
        >
          <span aria-hidden="true" className={`inline-block transition-transform ${open ? 'rotate-90' : ''}`}>›</span> {subtasks.filter((s) => s.done).length}/{subtasks.length} subtasks
        </button>
      )}
      {[chip, actual].map((text) => text && (
        <span key={text} className="shrink-0 rounded bg-neutral-100 px-1.5 py-0.5 text-xs text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
          {text}
        </span>
      ))}
      {day !== null && !hideDay && (
        <span className={`shrink-0 text-xs ${overdue ? 'font-medium text-red-600 dark:text-red-400' : 'text-neutral-500'}`}>
          {overdue ? `Overdue · ${dayLabel(day, today)}` : dayLabel(day, today)}
        </span>
      )}
      {!done && task.repeat !== 'none' && (
        <span className="shrink-0 text-xs text-neutral-500">
          <span aria-hidden="true">↻</span> {repeatLabel(task.repeat)}
        </span>
      )}
      {!done && task.reminderAt !== null && (
        <span className="shrink-0 text-xs text-neutral-500">
          <span aria-hidden="true">🔔</span> {reminderLabel(task.reminderAt, Date.now())}
        </span>
      )}
      </span>
      <StartButton task={task} />
      {open && subtasks.length > 0 && (
        <ul aria-label={`Subtasks of ${task.title}`} className="order-last basis-full space-y-1.5 pb-1 pl-7">
          {subtasks.map((s) => (
            <li key={s.id} className="flex items-start gap-2.5 text-sm">
              <span className="mt-0.5 flex"><Check label={s.title} checked={s.done} onChange={(on) => patchSubtask(useTasksStore.getState().ctx(), task.id, s.id, { done: on })} /></span>
              <span className={`min-w-0 break-words ${s.done ? 'text-neutral-500 line-through' : ''}`}>{s.title}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

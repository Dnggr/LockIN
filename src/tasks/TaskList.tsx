import { useRef } from 'react'
import { rescheduleTo } from '../calendar/reschedule'
import { showToast } from '../ui/toast'
import { useGlide } from '../ui/useGlide'
import { daysBetween, type DateStr } from './dates'
import { GhostRow, useDoneGhosts, withGhosts } from './DoneGhost'
import { ruleOf } from './repeat'
import { TaskRow } from './TaskRow'
import { updateTask, type TaskInput } from './tasksRepo'
import { useTasksStore } from './tasksStore'
import { isOverdue, taskDay, type Task } from './taskModel'

/** Every week, month or year counts from the task's day: moving that one would move all that follow. */
const canMove = (t: Task) => {
  const rule = ruleOf(t.repeat)
  return !rule || rule.days !== null || rule.unit === 'day'
}

/** Overdue tasks to today in one go, with one Undo. */
function moveToToday(tasks: Task[], today: DateStr): void {
  const { ctx } = useTasksStore.getState()
  let cleared = false
  const before = tasks.map((t) => {
    const patch = rescheduleTo(t, today)
    cleared ||= patch.reminderAt === null
    updateTask(ctx(), t.id, patch)
    return { id: t.id, was: Object.fromEntries(Object.keys(patch).map((k) => [k, t[k as keyof TaskInput]])) as Partial<TaskInput> }
  })
  showToast(`Moved ${tasks.length === 1 ? '1 task' : `${tasks.length} tasks`} to today.${cleared ? ' Reminders already past were cleared.' : ''}`, {
    action: { label: 'Undo', run: () => { for (const { id, was } of before) updateTask(ctx(), id, was) } },
  })
}

/** 'Tomorrow' or 'Mon, Dec 28'; the year only when it is another one. */
function heading(day: DateStr, today: DateStr): string {
  if (day <= today) return day < today ? 'Overdue' : 'Today'
  if (daysBetween(today, day) === 1) return 'Tomorrow'
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' as const }) })
}

/** Rows of open tasks under a heading per day (`grouped`), or in one list. Overdue ones have a button that moves them to today. */
export function TaskList({ tasks, today, tab, grouped, level: H, replaceState }: {
  tasks: Task[]
  today: DateStr
  tab: string
  grouped: boolean
  level: 'h2' | 'h3'
  replaceState?: object
}) {
  const { ghosts, drop } = useDoneGhosts(tasks, tab)
  const rows = withGhosts(tasks, ghosts)
  const first = useRef<HTMLDivElement>(null)
  useGlide(first, 'data-task-id', { scope: tab, inside: true })
  const groups: { name: string; rows: typeof rows }[] = []
  for (const r of rows) {
    const day = taskDay('ghost' in r && r.ghost ? r.task : (r as Task))
    const name = grouped && day !== null ? heading(day, today) : ''
    if (groups.at(-1)?.name !== name) groups.push({ name, rows: [] })
    groups.at(-1)!.rows.push(r)
  }
  const late = grouped ? tasks.filter((t) => isOverdue(t, today) && canMove(t)) : []
  // Nothing but today's tasks on Today: the heading would only repeat the tab.
  const bare = groups.length === 1 && groups[0].name === 'Today'
  return groups.map((g, i) => (
    <div key={g.name} ref={i === 0 ? first : undefined}>
      {g.name && !bare && (
        <div className={`flex min-h-7 items-center justify-between gap-2 ${i > 0 ? 'mt-3' : ''}`}>
          <H className={`text-xs font-semibold ${g.name === 'Overdue' ? 'text-red-600 dark:text-red-400' : 'text-neutral-500'}`}>{g.name}</H>
          {g.name === 'Overdue' && late.length > 0 && (
            <button type="button" onClick={() => moveToToday(late, today)} className="rounded px-2 py-1 text-xs text-blue-600 hover:bg-neutral-100 dark:text-blue-400 dark:hover:bg-neutral-800">
              Move {late.length} to today
            </button>
          )}
        </div>
      )}
      <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
        {g.rows.map((r) => 'ghost' in r && r.ghost
          ? <GhostRow key={`g-${r.task.id}`} task={r.task} height={r.height} onDone={() => drop(r.task.id)} />
          : <TaskRow key={(r as Task).id} task={r as Task} today={today} href={`/tasks/${(r as Task).id}?tab=${tab}`} replaceState={replaceState} hideDay={!!g.name && g.name !== 'Overdue'} />)}
      </ul>
    </div>
  ))
}

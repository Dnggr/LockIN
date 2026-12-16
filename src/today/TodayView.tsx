import { useMemo, type ReactNode } from 'react'
import { Link } from 'react-router'
import { sleepHours } from '../health/healthModel'
import { useHealthStore } from '../health/healthStore'
import { MoodPicker } from '../health/MoodPicker'
import { WaterControl } from '../health/WaterControl'
import { GoalList } from '../motivation/GoalList'
import { HabitList } from '../motivation/HabitList'
import { QuoteCard } from '../motivation/QuoteCard'
import { isOnline } from '../sync/index'
import type { DateStr } from '../tasks/dates'
import { TaskRow } from '../tasks/TaskRow'
import { bucket } from '../tasks/taskModel'
import { useTasksStore } from '../tasks/tasksStore'
import { useToday } from '../tasks/useToday'
import { QuickNote } from './QuickNote'

/** `Wednesday, Dec 16`, from the local date string (no time zone shift). */
export function todayHeading(date: DateStr): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
}

const sectionCls = 'space-y-2 border-t border-neutral-200 pt-4 dark:border-neutral-800'

function Section({ name, to, children }: { name: string; to: string; children: ReactNode }) {
  return (
    <section aria-label={name} className={sectionCls}>
      <h2 className="font-semibold">
        <Link to={to} className="hover:underline">{name}</Link>
      </h2>
      {children}
    </section>
  )
}

function TodayTasks({ today }: { today: DateStr }) {
  const tasks = useTasksStore((s) => s.tasks)
  const serverSynced = useTasksStore((s) => s.serverSynced)
  const list = useMemo(() => bucket(tasks, today).today, [tasks, today])
  // An empty cache is not proof of no tasks until the server has answered (or we are offline with a cache).
  const final = serverSynced || (tasks.length > 0 && !isOnline())
  if (list.length === 0) {
    return final ? (
      <p className="text-sm text-neutral-500">
        Nothing due today. <Link to="/tasks" className="underline">Open Tasks</Link>
      </p>
    ) : null
  }
  return (
    <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
      {list.map((t) => <TaskRow key={t.id} task={t} today={today} href={`/tasks/${t.id}?tab=today`} />)}
    </ul>
  )
}

function LastNight({ date }: { date: DateStr }) {
  // R3: sleep belongs to the day you woke up, so last night is today's doc.
  const hours = useHealthStore((s) => sleepHours(s.byDate[date]?.sleepStart ?? null, s.byDate[date]?.sleepEnd ?? null))
  return <span className="tabular-nums">{hours === null ? 'Not logged' : `${hours.toFixed(1)} h`}</span>
}

/** R6: the day at a glance. Every date follows useToday, so the page rolls over at midnight. */
export function TodayView() {
  const today = useToday()
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-6 py-8">
      <h1 className="text-2xl font-bold">{todayHeading(today)}</h1>
      <QuoteCard date={today} />

      <Section name="Tasks" to="/tasks">
        <TodayTasks today={today} />
      </Section>

      <Section name="Health" to="/health">
        <div className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-sm">
          <span className="text-neutral-500">Water</span>
          <WaterControl date={today} />
          <span className="text-neutral-500">Sleep</span>
          <LastNight date={today} />
          <span className="text-neutral-500">Mood</span>
          <MoodPicker date={today} />
        </div>
      </Section>

      <Section name="Habits" to="/motivation">
        <HabitList date={today} onlyScheduled />
      </Section>

      <Section name="Goals" to="/motivation">
        <GoalList compact />
      </Section>

      <div className={sectionCls}>
        <QuickNote />
      </div>
    </div>
  )
}

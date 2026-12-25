import { useMemo, type ReactNode } from 'react'
import { Link } from 'react-router'
import { sleepHours } from '../health/healthModel'
import { useHealthStore } from '../health/healthStore'
import { MoodPicker } from '../health/MoodPicker'
import { WaterControl } from '../health/WaterControl'
import { GoalList, ProgressBar } from '../motivation/GoalList'
import { HabitList } from '../motivation/HabitList'
import { QuoteCard } from '../motivation/QuoteCard'
import { BackupNotice } from '../local/BackupNotice'
import { isOnline } from '../sync/index'
import type { DateStr } from '../tasks/dates'
import { GhostRow, useDoneGhosts, withGhosts } from '../tasks/DoneGhost'
import { TaskRow } from '../tasks/TaskRow'
import { bucket, type Task } from '../tasks/taskModel'
import { useTasksStore } from '../tasks/tasksStore'
import { useHoursReady, useHoursStore } from '../templates/hoursStore'
import { activeOjtLog, logSummary } from '../templates/ojtModel'
import { useToday } from '../tasks/useToday'
import { useMotivationReady, useMotivationStore } from '../motivation/motivationStore'
import { QuickNote } from './QuickNote'

/** `Wednesday, Dec 16`, from the local date string (no time zone shift). */
export function todayHeading(date: DateStr): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
}

const sectionCls = 'min-w-0 space-y-2 border-t border-neutral-200 pt-4 dark:border-neutral-800'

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
  const loaded = useTasksStore((s) => s.loaded)
  const list = useMemo(() => bucket(tasks, today).today, [tasks, today])
  // An empty cache is not proof of no tasks until the server has answered, or the device is offline with its cache loaded.
  const final = loaded && (serverSynced || !isOnline())
  const { ghosts, drop } = useDoneGhosts(list)
  const rows = withGhosts(list, ghosts)
  if (rows.length === 0) {
    return final ? (
      <p className="text-sm text-neutral-500">
        Nothing due today. <Link to="/tasks" className="underline">Open Tasks</Link>
      </p>
    ) : null
  }
  return (
    <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
      {rows.map((r) => 'ghost' in r && r.ghost
        ? <GhostRow key={`g-${r.task.id}`} task={r.task} height={r.height} onDone={() => drop(r.task.id)} />
        : <TaskRow key={r.id} task={r as Task} today={today} href={`/tasks/${r.id}?tab=today`} />)}
    </ul>
  )
}

function LastNight({ date }: { date: DateStr }) {
  // R3: sleep belongs to the day you woke up, so last night is today's doc.
  const hours = useHealthStore((s) => sleepHours(s.byDate[date]?.sleepStart ?? null, s.byDate[date]?.sleepEnd ?? null))
  if (hours === null) return <span className="text-neutral-500">Not logged · <Link to="/health" className="underline">Log sleep</Link></span>
  return <span className="tabular-nums">{`${hours.toFixed(1)} h`}</span>
}

/** The first live OJT log as a goal-style row, progress only. Nothing when there is no live log. */
function OjtRow({ today }: { today: DateStr }) {
  const logs = useHoursStore((s) => s.logs)
  const entries = useHoursStore((s) => s.entries)
  const log = useMemo(() => activeOjtLog(logs), [logs])
  if (!log) return null
  const { total } = logSummary(log, entries, today)
  return (
    <div className="space-y-1 py-2">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 truncate font-medium">OJT</span>
        <span className="shrink-0 whitespace-nowrap tabular-nums text-sm">{`${total.toFixed(2)} / ${log.targetHours} h`}</span>
      </div>
      <ProgressBar name="OJT" pct={Math.min(100, Math.floor((total / log.targetHours) * 100))} />
    </div>
  )
}

/** R6: the day at a glance. Every date follows useToday, so the page rolls over at midnight. */
export function TodayView() {
  const today = useToday()
  const hasOjt = useHoursStore((s) => s.logs.some((l) => l.deletedAt === null))
  const hoursReady = useHoursReady()
  const hasGoals = useMotivationStore((s) => s.goals.some((g) => g.deletedAt === null))
  // M20: no heading over an empty body while the stores load; the section appears with its content.
  const motivationReady = useMotivationReady()
  const showGoals = hasGoals || hasOjt || (motivationReady && hoursReady)
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-6 py-8 md:max-w-5xl">
      <h1 className="text-2xl font-bold">{todayHeading(today)}</h1>
      <BackupNotice />
      <QuoteCard date={today} />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-x-8">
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

        {showGoals && (
          <Section name="Goals" to="/motivation">
            <GoalList compact hideEmpty={hasOjt} />
            <OjtRow today={today} />
          </Section>
        )}
      </div>

      <div className={sectionCls}>
        <QuickNote />
      </div>
    </div>
  )
}

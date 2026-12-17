import { useMemo, useState, type ReactNode } from 'react'
import { useFocusStore } from '../focus/focusStore'
import { MOOD_LABELS } from '../health/healthModel'
import { useHealthStore } from '../health/healthStore'
import { useMotivationStore } from '../motivation/motivationStore'
import { isOnline } from '../sync/index'
import { useTasksStore } from '../tasks/tasksStore'
import { useToday } from '../tasks/useToday'
import { useHoursStore } from '../templates/hoursStore'
import { activeOjtLog } from '../templates/ojtModel'
import { BarChart } from './charts/BarChart'
import { ChartCard, type CardStatus } from './charts/ChartCard'
import { fmtMinutes, fmtNum, longDay } from './charts/chartKit'
import { DotScale } from './charts/DotScale'
import { Heatmap } from './charts/Heatmap'
import { LineChart } from './charts/LineChart'
import {
  RANGES, averageOf, focusPerDay, habitGrid, moodSeries, niceScale, ojtCumulative, rangeDates, sleepSeries, sum, tasksDonePerDay,
  type StatsRange,
} from './statsModel'

type Sync = { loaded: boolean; serverSynced: boolean }
/** Empty means empty only once the server has answered, or the device is offline with its cache loaded. */
const settled = (s: Sync) => s.loaded && (s.serverSynced || !isOnline())

const MOOD_SCALE = [1, 2, 3, 4, 5].map((m) => MOOD_LABELS[m as 1 | 2 | 3 | 4 | 5])
const status = (ready: boolean, hasData: boolean): CardStatus => (!ready ? 'loading' : hasData ? 'ready' : 'empty')
const oneDec = (v: number) => fmtNum(Math.round(v * 10) / 10)

function Tile({ label, sub, value }: { label: string; sub: string; value: ReactNode }) {
  return (
    <div className="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
      <div className="text-xs text-neutral-500 dark:text-neutral-400">{label}</div>
      <div className="mt-1 text-2xl font-semibold">{value}</div>
      <div className="text-xs text-neutral-500 dark:text-neutral-400">{sub}</div>
    </div>
  )
}

const Pending = () => <span className="text-neutral-400 dark:text-neutral-600" aria-label="Loading">–</span>

export function StatsView() {
  const [range, setRange] = useState<StatsRange>(30)
  const today = useToday()
  const dates = useMemo(() => rangeDates(today, range), [today, range])

  const sessions = useFocusStore((s) => s.sessions)
  const focusReady = useFocusStore(settled)
  const tasks = useTasksStore((s) => s.tasks)
  const tasksReady = useTasksStore(settled)
  const logs = useHoursStore((s) => s.logs)
  const entries = useHoursStore((s) => s.entries)
  const hoursReady = useHoursStore(settled)
  const days = useHealthStore((s) => s.days)
  const healthReady = useHealthStore(settled)
  const habits = useMotivationStore((s) => s.habits)
  const habitsReady = useMotivationStore(settled)

  const focus = useMemo(() => focusPerDay(sessions, dates), [sessions, dates])
  const done = useMemo(() => tasksDonePerDay(tasks, dates), [tasks, dates])
  const ojt = useMemo(() => ojtCumulative(logs, entries, dates), [logs, entries, dates])
  const sleep = useMemo(() => sleepSeries(days, dates), [days, dates])
  const mood = useMemo(() => moodSeries(days, dates), [days, dates])
  const grid = useMemo(() => habitGrid(habits, today), [habits, today])

  const focusScale = niceScale(Math.max(...focus))
  const doneScale = niceScale(Math.max(...done))
  const ojtScale = niceScale(Math.max(ojt.target, ...ojt.values))
  const sleepScale = niceScale(Math.max(10, ...sleep.map((v) => v ?? 0)))
  const avgSleep = averageOf(sleep)
  const when = `Last ${range} days`

  const dayTable = (head: string, vals: (number | null)[], f: (v: number) => string) => ({
    head: ['Date', head],
    rows: dates.map((d, i) => [longDay(d), vals[i] === null ? '' : f(vals[i] as number)]).reverse(),
  })

  return (
    <div className="stats-viz mx-auto max-w-5xl space-y-5 px-4 py-6 md:px-6 md:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Stats</h1>
        <div role="group" aria-label="Range" className="flex gap-2">
          {RANGES.map((r) => (
            <button key={r} type="button" aria-pressed={range === r} onClick={() => setRange(r)}
              className={`rounded border px-3 py-1 text-sm ${range === r ? 'border-blue-600 bg-blue-600 text-white' : 'border-neutral-300 dark:border-neutral-700'}`}>
              {r} days
            </button>
          ))}
        </div>
      </div>

      <section aria-label="Totals" className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Focus time" sub={when} value={focusReady ? fmtMinutes(sum(focus)) : <Pending />} />
        <Tile label="Tasks done" sub={when} value={tasksReady ? sum(done) : <Pending />} />
        <Tile label="OJT hours" sub="All time" value={hoursReady ? (activeOjtLog(logs) ? `${oneDec(ojt.total)} / ${fmtNum(ojt.target)} h` : 'No log yet') : <Pending />} />
        <Tile label="Average sleep" sub={when} value={healthReady ? (avgSleep === null ? '–' : `${oneDec(avgSleep)} h`) : <Pending />} />
      </section>

      <section aria-label="Charts" className="grid gap-4 md:grid-cols-2">
        <ChartCard title="Focus minutes per day" status={status(focusReady, sum(focus) > 0)} table={dayTable('Minutes', focus, (v) => String(v))}>
          <BarChart label={`Focus minutes per day, last ${range} days`} dates={dates} values={focus} ticks={focusScale.ticks} yMax={focusScale.max} format={fmtMinutes} />
        </ChartCard>
        <ChartCard title="Tasks done per day" status={status(tasksReady, sum(done) > 0)} table={dayTable('Tasks', done, (v) => String(v))}>
          <BarChart label={`Tasks done per day, last ${range} days`} dates={dates} values={done} ticks={doneScale.ticks} yMax={doneScale.max} format={(v) => `${v} ${v === 1 ? 'task' : 'tasks'}`} />
        </ChartCard>
        <ChartCard title="OJT hours, cumulative" status={status(hoursReady, ojt.hasData)}
          table={{ head: ['Date', 'Hours', 'Target'], rows: dates.map((d, i) => [longDay(d), oneDec(ojt.values[i]), fmtNum(ojt.target)]).reverse() }}>
          <LineChart label={`OJT hours, cumulative, last ${range} days`} dates={dates} values={ojt.values} ticks={ojtScale.ticks} yMax={ojtScale.max}
            area markers="end" reference={{ value: ojt.target, label: `Target ${fmtNum(ojt.target)} h` }}
            format={(v) => `${oneDec(v)} h`} note={() => `Target ${fmtNum(ojt.target)} h`} />
        </ChartCard>
        <ChartCard title="Sleep hours per night" status={status(healthReady, sleep.some((v) => v !== null))} table={dayTable('Hours', sleep, oneDec)}>
          <LineChart label={`Sleep hours per night, last ${range} days`} dates={dates} values={sleep} ticks={sleepScale.ticks} yMax={sleepScale.max} format={(v) => `${oneDec(v)} h`} />
        </ChartCard>
        <ChartCard title="Mood per day" status={status(healthReady, mood.some((v) => v !== null))}
          table={dayTable('Mood', mood, (v) => `${MOOD_LABELS[v as 1 | 2 | 3 | 4 | 5]} (${v} of 5)`)}>
          <DotScale label={`Mood per day, last ${range} days`} dates={dates} values={mood} scale={MOOD_SCALE} />
        </ChartCard>
        <ChartCard title="Habits, last 12 weeks" className="md:col-span-2" aspect={3} status={status(habitsReady, grid.length > 0)}
          table={{
            head: ['Date', ...grid.map((r) => r.name)],
            rows: (grid[0]?.cells ?? []).map((c, i) => [`${longDay(c.date)}${c.date.slice(0, 4) !== today.slice(0, 4) ? `, ${c.date.slice(0, 4)}` : ''}`, ...grid.map((r) => ({ done: 'Done', missed: 'Missed', off: '' })[r.cells[i].state])]).reverse(),
          }}>
          <Heatmap rows={grid} />
        </ChartCard>
      </section>
    </div>
  )
}

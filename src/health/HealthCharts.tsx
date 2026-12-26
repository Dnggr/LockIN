import { useMemo, useState } from 'react'
import { usePrefsStore } from '../settings/prefsStore'
import type { DateStr } from '../tasks/dates'
import { dayRange, exerciseMinutes, series, sleepHours } from './healthModel'
import { useHealthStore } from './healthStore'

// Plain SVG, one accent hue (blue 600 light / 400 dark) for the measure, neutral grays for chrome.
// Missing days draw nothing; a gap is not a zero.
const W = 320
const H = 150
const L = 30
const R = 8
const T = 10
const B = 22
const PW = W - L - R
const PH = H - T - B

const MARK = 'mark fill-blue-600 dark:fill-blue-400'
const GRID = 'stroke-neutral-200 dark:stroke-neutral-800'
const TICK = 'fill-neutral-500 text-[9px]'

interface ChartProps {
  title: string
  range: 7 | 30
  dates: DateStr[]
  values: (number | null)[]
  yMax: number
  yMin?: number
  ticks: number[]
  unit: string
  kind: 'bar' | 'dot'
  goal?: number
}

function Chart({ title, range, dates, values, yMax, yMin = 0, ticks, unit, kind, goal }: ChartProps) {
  const slot = PW / dates.length
  const y = (v: number) => T + PH - ((v - yMin) / (yMax - yMin)) * PH
  const label = `${title}, last ${range} days`
  const xLabels = dates.map((d, i) => ({ d, i })).filter(({ i }) => (range === 7 ? true : i % 7 === 0 || i === dates.length - 1))
  return (
    <figure className="space-y-1">
      <figcaption className="text-sm font-medium">{title}</figcaption>
      <svg role="img" aria-label={label} viewBox={`0 0 ${W} ${H}`} className="w-full">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className={GRID} strokeWidth={1} />
            <text x={L - 4} y={y(t) + 3} textAnchor="end" className={TICK}>{t}</text>
          </g>
        ))}
        {goal !== undefined && goal <= yMax && (
          <line x1={L} x2={W - R} y1={y(goal)} y2={y(goal)} strokeWidth={1.5} strokeDasharray="4 3"
            className="stroke-neutral-500 dark:stroke-neutral-400" />
        )}
        {values.map((v, i) => {
          if (v === null) return null
          const cx = L + slot * i + slot / 2
          const text = `${dates[i]}: ${Number.isInteger(v) ? v : v.toFixed(1)} ${unit}`
          if (kind === 'dot') {
            return <circle key={dates[i]} cx={cx} cy={y(v)} r={4} strokeWidth={2} className={`${MARK} stroke-white dark:stroke-neutral-950`}><title>{text}</title></circle>
          }
          const w = Math.min(slot * 0.6, 20)
          const top = y(Math.min(v, yMax))
          return <rect key={dates[i]} x={cx - w / 2} y={top} width={w} height={Math.max(0, T + PH - top)} rx={2} className={MARK}><title>{text}</title></rect>
        })}
        {xLabels.map(({ d, i }) => (
          <text key={d} x={L + slot * i + slot / 2} y={H - 6} textAnchor="middle" className={TICK}>
            {range === 7 ? d.slice(8) : `${d.slice(5, 7)}-${d.slice(8)}`}
          </text>
        ))}
      </svg>
    </figure>
  )
}

const niceMax = (max: number, step: number, min: number) => Math.max(min, Math.ceil(max / step) * step)
const ticksTo = (max: number, n = 4) => Array.from({ length: n + 1 }, (_, i) => Math.round((max / n) * i * 10) / 10)

export function HealthCharts({ endDate }: { endDate: DateStr }) {
  const [range, setRange] = useState<7 | 30>(7)
  const days = useHealthStore((s) => s.days)
  const goal = usePrefsStore((s) => s.prefs.waterGoal)
  const dates = useMemo(() => dayRange(endDate, range), [endDate, range])

  const water = series(days, dates, (d) => (d.water > 0 ? d.water : null))
  const sleep = series(days, dates, (d) => sleepHours(d.sleepStart, d.sleepEnd))
  const mood = series(days, dates, (d) => d.mood)
  const exercise = series(days, dates, (d) => (exerciseMinutes(d) > 0 ? exerciseMinutes(d) : null))
  const has = (v: (number | null)[]) => v.some((x) => x !== null)
  // The month decides if there is anything to show, the range which charts: an empty one says nothing.
  const month = useMemo(() => {
    const last = dayRange(endDate, 30)
    return days.some((d) => last.includes(d.date) && (d.water > 0 || d.mood !== null || exerciseMinutes(d) > 0 || sleepHours(d.sleepStart, d.sleepEnd) !== null))
  }, [days, endDate])
  const max = (v: (number | null)[]) => Math.max(0, ...v.map((x) => x ?? 0))

  const wMax = niceMax(Math.max(goal, max(water)), 4, 4)
  const sMax = niceMax(max(sleep), 4, 12)
  const eMax = niceMax(max(exercise), 60, 60)

  if (!month) return null
  const none = ![water, sleep, mood, exercise].some(has)

  return (
    <section aria-label="Charts" className="space-y-3 border-t border-neutral-200 pt-4 dark:border-neutral-800">
      <div className="flex gap-2">
        {([7, 30] as const).map((r) => (
          <button key={r} type="button" aria-pressed={range === r} onClick={() => setRange(r)}
            className={`rounded border px-3 py-1 text-sm ${range === r ? 'border-blue-600 bg-blue-600 text-white' : 'border-neutral-300 dark:border-neutral-700'}`}>
            {r} days
          </button>
        ))}
      </div>
      {none && <p className="text-sm text-neutral-500">Nothing logged in the last {range} days.</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        {has(water) && <Chart title="Water" range={range} dates={dates} values={water} yMax={wMax} ticks={ticksTo(wMax)} unit="glasses" kind="bar" goal={goal} />}
        {has(sleep) && <Chart title="Sleep" range={range} dates={dates} values={sleep} yMax={sMax} ticks={ticksTo(sMax)} unit="h" kind="bar" />}
        {has(mood) && <Chart title="Mood" range={range} dates={dates} values={mood} yMax={5} yMin={1} ticks={[1, 2, 3, 4, 5]} unit="of 5" kind="dot" />}
        {has(exercise) && <Chart title="Exercise" range={range} dates={dates} values={exercise} yMax={eMax} ticks={ticksTo(eMax)} unit="min" kind="bar" />}
      </div>
    </section>
  )
}

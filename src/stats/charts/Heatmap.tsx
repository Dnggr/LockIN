import type { HabitRow } from '../statsModel'
import { monthDay, longDay, useHover } from './chartKit'
import { Tooltip } from './Tooltip'

const CELL = 10
const GAP = 2
const ROW_H = 18

const STATE_TEXT = { done: 'Done', missed: 'Missed', off: 'Not scheduled' } as const

function Row({ row }: { row: HabitRow }) {
  const n = row.cells.length
  const vbW = n * (CELL + GAP) - GAP
  const hover = useHover(n, vbW, 0, vbW)
  const i = hover.index
  return (
    <div className="space-y-1">
      <div className="truncate text-xs text-neutral-700 dark:text-neutral-300">{row.name}</div>
      <div className="relative">
        {/* Stretched horizontally to the card; the rects are plain blocks, so the stretch distorts nothing. */}
        <svg role="img" aria-label={`${row.name}, last 12 weeks`} viewBox={`0 0 ${vbW} ${ROW_H}`} preserveAspectRatio="none" className="block w-full touch-pan-y select-none rounded outline-offset-2" style={{ height: ROW_H }} {...hover.svgProps}>
          {row.cells.map((c, k) => c.state === 'off' ? null : (
            <rect key={c.date} x={k * (CELL + GAP)} y={0} width={CELL} height={ROW_H} rx={1} className="fx-fade-in" style={{ fill: c.state === 'done' ? 'var(--viz-series)' : 'var(--viz-low)' }} />
          ))}
          {i !== null && <rect x={i * (CELL + GAP) - 1} y={0} width={CELL + 2} height={ROW_H} rx={1} fill="none" strokeWidth={1.5} vectorEffect="non-scaling-stroke" className="stroke-neutral-900 dark:stroke-neutral-100" />}
        </svg>
        {i !== null && <Tooltip above leftPct={((i * (CELL + GAP) + CELL / 2) / vbW) * 100} tip={{ title: longDay(row.cells[i].date), value: STATE_TEXT[row.cells[i].state] }} />}
      </div>
    </div>
  )
}

/** One row per habit, one cell per day, oldest first. Off-schedule days are blank. */
export function Heatmap({ rows }: { rows: HabitRow[] }) {
  const cells = rows[0]?.cells ?? []
  const firsts = cells.map((c, k) => ({ c, k })).filter(({ c, k }) => c.date.endsWith('-01') && k >= 14 && k <= cells.length - 12)
  return (
    <div className="space-y-3">
      {rows.map((r) => <Row key={r.id} row={r} />)}
      <div className="relative h-4 text-[10px] text-neutral-500 dark:text-neutral-400" aria-hidden="true">
        <span className="absolute left-0">{cells.length ? monthDay(cells[0].date) : ''}</span>
        {firsts.map(({ c, k }) => <span key={c.date} className="absolute" style={{ left: `${(k / cells.length) * 100}%` }}>{monthDay(c.date)}</span>)}
        <span className="absolute right-0">Today</span>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-600 dark:text-neutral-400">
        <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: 'var(--viz-series)' }} />Done</span>
        <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: 'var(--viz-low)' }} />Missed</span>
        <span>Blank: not scheduled</span>
      </div>
    </div>
  )
}

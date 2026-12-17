import type { DateStr } from '../../tasks/dates'
import { Axes } from './Axes'
import { AXIS_TEXT, H, L, PH, PW, R, T, W, longDay, useHover } from './chartKit'
import { Tooltip } from './Tooltip'

export interface RefLine { value: number; label: string }

/**
 * Where the reference label goes: above the dashed line at its start, unless the series passes through
 * that spot, then below. `ys` are the series' y coordinates under the label's span (px, viewBox units),
 * `yRef` the dashed line's y. The text is ~10 px tall, 4 px off the line.
 */
export function labelSide(ys: number[], yRef: number): 'above' | 'below' {
  const hits = (lo: number, hi: number) => ys.some((y) => y >= lo - 2 && y <= hi + 2)
  return hits(yRef - 16, yRef) && !hits(yRef, yRef + 16) ? 'below' : 'above'
}

/**
 * One 2px line, gaps where the value is null (a gap is not a zero). Markers sit on every point for up to
 * 14 days, else only on points that would otherwise vanish (no neighbour). A reference line is dashed
 * and muted, never the series color.
 */
export function LineChart({ label, dates, values, ticks, yMax, format, note, area = false, reference, markers = 'auto' }: {
  label: string
  dates: DateStr[]
  values: (number | null)[]
  ticks: number[]
  yMax: number
  format: (v: number) => string
  note?: (v: number) => string | undefined
  area?: boolean
  reference?: RefLine
  /** auto: every point up to 14 days, else only lone points and the last; end: only the last (for running totals). */
  markers?: 'auto' | 'end'
}) {
  const hover = useHover(dates.length, W, L, PW)
  const slot = PW / dates.length
  const x = (k: number) => L + slot * k + slot / 2
  const y = (v: number) => T + PH - (Math.min(v, yMax) / yMax) * PH
  const segments: number[][] = []
  values.forEach((v, k) => {
    if (v === null) return
    if (k > 0 && values[k - 1] !== null) segments[segments.length - 1].push(k)
    else segments.push([k])
  })
  // The series under the label's span decides which side of the dashed line the label sits on.
  const labelEnd = L + 4 + (reference ? reference.label.length * 5.6 : 0)
  const underLabel = values.flatMap((v, k) => (v !== null && x(k) - 4 <= labelEnd ? [y(v)] : []))
  const refSide = reference ? labelSide(underLabel, y(reference.value)) : 'above'
  const i = hover.index
  const iv = i === null ? null : values[i]
  const dense = markers === 'end' || dates.length > 14
  return (
    <div className="relative">
      <svg role="img" aria-label={label} viewBox={`0 0 ${W} ${H}`} className="w-full touch-pan-y select-none rounded outline-offset-2" {...hover.svgProps}>
        <Axes dates={dates} ticks={ticks} yMax={yMax} />
        {reference && (
          <g>
            <line x1={L} x2={W - R} y1={y(reference.value)} y2={y(reference.value)} strokeWidth={1.5} strokeDasharray="6 4" className="stroke-neutral-500 dark:stroke-neutral-400" />
            <text x={L + 4} y={y(reference.value) + (refSide === 'below' ? 13 : -4)} textAnchor="start" className={AXIS_TEXT}>{reference.label}</text>
          </g>
        )}
        {i !== null && <line x1={x(i)} x2={x(i)} y1={T} y2={T + PH} strokeWidth={1} className="stroke-neutral-400 dark:stroke-neutral-600" />}
        {segments.map((seg) => {
          const pts = seg.map((k) => `${x(k)},${y(values[k] as number)}`)
          return (
            <g key={seg[0]}>
              {area && seg.length > 1 && <polygon points={`${x(seg[0])},${T + PH} ${pts.join(' ')} ${x(seg[seg.length - 1])},${T + PH}`} style={{ fill: 'var(--viz-series)', opacity: 0.1 }} />}
              {seg.length > 1 && <polyline points={pts.join(' ')} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className="fx-fade-in" style={{ stroke: 'var(--viz-series)' }} />}
            </g>
          )
        })}
        {values.map((v, k) => {
          if (v === null) return null
          const alone = values[k - 1] == null && values[k + 1] == null
          const last = k === dates.length - 1 || values.slice(k + 1).every((n) => n === null)
          if (dense && !(markers === 'auto' && alone) && !last && k !== i) return null
          return <circle key={dates[k]} cx={x(k)} cy={y(v)} r={4} strokeWidth={2} className="stroke-white dark:stroke-neutral-950" style={{ fill: 'var(--viz-series)' }} />
        })}
      </svg>
      {i !== null && (
        <Tooltip
          leftPct={(x(i) / W) * 100}
          tip={{ title: longDay(dates[i]), value: iv === null ? 'No data' : format(iv), note: iv === null ? undefined : note?.(iv) }}
        />
      )}
    </div>
  )
}

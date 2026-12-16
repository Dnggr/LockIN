import type { DateStr } from '../../tasks/dates'
import { Axes } from './Axes'
import { H, PH, R, T, W, longDay, useHover } from './chartKit'
import { Tooltip } from './Tooltip'

export const DOT_LEFT = 46

/** Dots on a small ordered scale (1..max), labelled by word on the y axis. No line: the days are separate answers. */
export function DotScale({ label, dates, values, scale }: {
  label: string
  dates: DateStr[]
  values: (number | null)[]
  /** Labels for 1..n, lowest first. */
  scale: string[]
}) {
  const left = DOT_LEFT
  const pw = W - left - R
  const hover = useHover(dates.length, W, left, pw)
  const slot = pw / dates.length
  const n = scale.length
  const y = (v: number) => T + PH - ((v - 1) / (n - 1)) * PH
  const x = (k: number) => left + slot * k + slot / 2
  const i = hover.index
  const iv = i === null ? null : values[i]
  return (
    <div className="relative">
      <svg role="img" aria-label={label} viewBox={`0 0 ${W} ${H}`} className="w-full touch-pan-y select-none rounded outline-offset-2" {...hover.svgProps}>
        <Axes dates={dates} left={left} ticks={scale.map((_, k) => k + 1)} yMax={scale.length} yMin={1} yLabel={(v) => scale[v - 1]} />
        {i !== null && <rect x={left + slot * i} y={T} width={slot} height={PH} className="fill-neutral-500/10" />}
        {values.map((v, k) => (v === null ? null : (
          <circle key={dates[k]} cx={x(k)} cy={y(v)} r={4} strokeWidth={2} className="fx-fade-in stroke-white dark:stroke-neutral-950" style={{ fill: 'var(--viz-series)' }} />
        )))}
      </svg>
      {i !== null && (
        <Tooltip leftPct={(x(i) / W) * 100} tip={{ title: longDay(dates[i]), value: iv === null ? 'No data' : scale[iv - 1], note: iv === null ? undefined : `${iv} of ${n}` }} />
      )}
    </div>
  )
}

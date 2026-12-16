import type { DateStr } from '../../tasks/dates'
import { Axes } from './Axes'
import { H, L, PH, PW, T, W, longDay, useHover } from './chartKit'
import { Tooltip } from './Tooltip'

const MAX_BAR = 24

/** Rounded data end, square at the baseline. */
function barPath(x: number, y: number, w: number, h: number): string {
  const r = Math.min(4, h, w / 2)
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`
}

/** One series of bars from a zero baseline. A zero day draws nothing but still answers hover. */
export function BarChart({ label, dates, values, ticks, yMax, format }: {
  label: string
  dates: DateStr[]
  values: number[]
  ticks: number[]
  yMax: number
  /** Full value text for the tooltip, e.g. `45 min`. */
  format: (v: number) => string
}) {
  const hover = useHover(dates.length, W, L, PW)
  const slot = PW / dates.length
  const bw = Math.min(MAX_BAR, Math.max(2, slot - 2))
  const i = hover.index
  return (
    <div className="relative">
      <svg role="img" aria-label={label} viewBox={`0 0 ${W} ${H}`} className="w-full touch-pan-y select-none rounded outline-offset-2" {...hover.svgProps}>
        {i !== null && <rect x={L + slot * i} y={T} width={slot} height={PH} className="fill-neutral-500/10" />}
        <Axes dates={dates} ticks={ticks} yMax={yMax} />
        {values.map((v, k) => {
          if (v <= 0) return null
          const h = Math.max(1, (Math.min(v, yMax) / yMax) * PH)
          return (
            <path key={dates[k]} d={barPath(L + slot * k + (slot - bw) / 2, T + PH - h, bw, h)} className="fx-grow" style={{ fill: 'var(--viz-series)', opacity: i === null || i === k ? 1 : 0.8 }} />
          )
        })}
      </svg>
      {i !== null && <Tooltip leftPct={((L + slot * i + slot / 2) / W) * 100} tip={{ title: longDay(dates[i]), value: format(values[i]) }} />}
    </div>
  )
}

import type { DateStr } from '../../tasks/dates'
import { AXIS_TEXT, BASELINE, GRID, H, L, PH, R, T, W, labelIndexes, tickLabel } from './chartKit'

/** Recessive chrome: hairline grid, one baseline, small gray ticks. Zero baseline sits at the plot bottom. */
export function Axes({ dates, ticks, yMax, yMin = 0, yLabel = String, left = L }: {
  dates: DateStr[]
  ticks: number[]
  yMax: number
  yMin?: number
  yLabel?: (v: number) => string
  /** Left margin in viewBox units; wider when the y labels are words. */
  left?: number
}) {
  const y = (v: number) => T + PH - ((v - yMin) / (yMax - yMin)) * PH
  const slot = (W - left - R) / dates.length
  return (
    <g>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={left} x2={W - R} y1={y(t)} y2={y(t)} strokeWidth={1} className={t === yMin ? BASELINE : GRID} />
          <text x={left - 5} y={y(t) + 3} textAnchor="end" className={AXIS_TEXT}>{yLabel(t)}</text>
        </g>
      ))}
      {labelIndexes(dates.length).map((i) => (
        <text key={dates[i]} x={left + slot * i + slot / 2} y={H - 7} textAnchor="middle" className={AXIS_TEXT}>
          {tickLabel(dates[i], dates.length)}
        </text>
      ))}
    </g>
  )
}

import type { DateStr } from '../tasks/dates'
import { DayCell, localDate, type DayEntry } from './DayCell'

const EMPTY: DayEntry = { tasks: [], deadlines: [] }
export const MAX_CHIPS = 3

export function MonthGrid({
  grid,
  month0,
  entries,
  today,
  onMore,
}: {
  grid: DateStr[][]
  month0: number
  entries: Map<DateStr, DayEntry>
  today: DateStr
  onMore: (day: DateStr) => void
}) {
  return (
    <div aria-label="Month" role="group" className="grid grid-cols-7">
      {grid[0].map((d) => (
        <div key={d} className="px-1 py-1 text-center text-xs font-medium text-neutral-500">
          {localDate(d).toLocaleDateString(undefined, { weekday: 'short' })}
        </div>
      ))}
      {grid.flat().map((d) => (
        <DayCell
          key={d}
          day={d}
          entry={entries.get(d) ?? EMPTY}
          today={today}
          dimmed={localDate(d).getMonth() !== month0}
          limit={MAX_CHIPS}
          onMore={onMore}
        />
      ))}
    </div>
  )
}

import type { DateStr } from '../tasks/dates'
import { DayCell, localDate, type DayEntry } from './DayCell'

const EMPTY: DayEntry = { tasks: [], deadlines: [] }

/** Vertical list on a phone, seven columns from md. */
export function WeekList({ days, entries, today }: { days: DateStr[]; entries: Map<DateStr, DayEntry>; today: DateStr }) {
  return (
    <div role="list" aria-label="Week" className="grid grid-cols-1 md:grid-cols-7">
      {days.map((d) => (
        <div key={d} role="listitem">
          <DayCell
            day={d}
            entry={entries.get(d) ?? EMPTY}
            today={today}
            compact
            label={localDate(d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })}
          />
        </div>
      ))}
    </div>
  )
}

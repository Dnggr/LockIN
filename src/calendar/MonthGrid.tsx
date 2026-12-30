import { useMemo } from 'react'
import type { DateStr } from '../tasks/dates'
import { Chip } from './Chip'
import { dateText, longDay } from './dateText'
import type { Item } from './items'
import { lanes } from './layout'

export const MAX_CHIPS = 3

export function MonthGrid({ grid, month, items, today, heldKey, ghost, onOpen, onDay }: {
  grid: DateStr[][]
  /** 'YYYY-MM': the other days are dimmed. */
  month: string
  items: Item[]
  today: DateStr
  heldKey: string | null
  ghost: Item | null
  onOpen(item: Item): void
  onDay(day: DateStr): void
}) {
  // The one that is held comes first in its week, or it could end up under "+2 more".
  const weeks = useMemo(() => grid.map((days) => lanes(ghost ? [ghost, ...items] : items, days)), [grid, items, ghost])
  return (
    <div data-stage="" role="group" aria-label="Month" className="flex min-h-0 flex-1 flex-col overflow-y-auto rounded border border-neutral-200 dark:border-neutral-800">
      <div aria-hidden="true" className="grid grid-cols-7">
        {grid[0].map((d) => <div key={d} className="py-1 text-center text-xs font-medium text-neutral-500">{dateText(d, { weekday: 'short' })}</div>)}
      </div>
      {grid.map((days, w) => (
        <div key={days[0]} className="grid min-h-28 flex-1 grid-cols-7">
          {days.map((d, i) => {
            const line = weeks[w][i]
            const more = line.slice(MAX_CHIPS).filter(Boolean).length
            return (
              <div key={d} data-drop="month" data-day={d} className={`min-w-0 space-y-px border-t border-neutral-200 pb-1 dark:border-neutral-800 ${i > 0 ? 'border-l' : ''} ${d.startsWith(month) ? '' : 'bg-neutral-50 dark:bg-neutral-900/50'}`}>
                <div className="text-center">
                  <button
                    type="button"
                    aria-label={longDay(d)}
                    aria-current={d === today ? 'date' : undefined}
                    onClick={() => onDay(d)}
                    className={`my-0.5 inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs ${d === today ? 'bg-blue-600 font-semibold text-white' : `hover:bg-neutral-200 dark:hover:bg-neutral-800 ${d.startsWith(month) ? '' : 'text-neutral-500'}`}`}
                  >
                    {Number(d.slice(8))}
                  </button>
                </div>
                {line.slice(0, MAX_CHIPS).map((s, n) => (s ? <Chip key={s.item.key} item={s.item} first={s.first || i === 0} last={s.last || i === 6} held={s.item.key === heldKey} onOpen={onOpen} /> : <div key={n} className="h-5" />))}
                {more > 0 && (
                  <button type="button" onClick={() => onDay(d)} className="block w-full truncate rounded px-1.5 text-left text-xs text-neutral-600 hover:bg-neutral-200 dark:text-neutral-400 dark:hover:bg-neutral-800">+{more} more</button>
                )}
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}

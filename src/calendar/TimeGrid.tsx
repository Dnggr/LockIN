import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { DateStr } from '../tasks/dates'
import { Block, Chip } from './Chip'
import { dateText, longDay } from './dateText'
import { inLane, minLabel, partOn, type Item } from './items'
import { columns, lanes } from './layout'
import { HOUR } from './useGridDrag'

const px = (min: number) => (min / 60) * HOUR
const minutesNow = () => new Date().getHours() * 60 + new Date().getMinutes()

function useMinute(): number {
  const [min, setMin] = useState(minutesNow)
  useEffect(() => {
    const id = setInterval(() => setMin(minutesNow()), 30_000)
    return () => clearInterval(id)
  }, [])
  return min
}

/** Day and Week: the hours down, the days across, and above them what lasts all day. */
export function TimeGrid({ days, items, today, heldKey, ghost, onOpen, onDay }: {
  days: DateStr[]
  items: Item[]
  today: DateStr
  /** The item being dragged: it stays, faded, where it was. */
  heldKey: string | null
  ghost: Item | null
  onOpen(item: Item): void
  onDay(day: DateStr): void
}) {
  const now = useMinute()
  const box = useRef<HTMLDivElement>(null)
  // Opens a little before now, or at 7:00 on other days. Only once: later the user decides.
  const [firstHour] = useState(() => (days.includes(today) ? Math.max(0, Math.floor(minutesNow() / 60) - 1) : 7))
  useLayoutEffect(() => { if (box.current) box.current.scrollTop = firstHour * HOUR }, [firstHour])

  const above = useMemo(() => lanes([...items.filter(inLane), ...(ghost && inLane(ghost) ? [ghost] : [])], days), [items, ghost, days])
  const inDay = useMemo(() => days.map((day) => {
    const parts = items.flatMap((item) => { const part = partOn(item, day); return part ? [{ item, ...part }] : [] })
    const cols = columns(parts)
    return parts.map((p, i) => ({ ...p, ...cols[i] }))
  }), [items, days])
  const grid = { gridTemplateColumns: `3.5rem repeat(${days.length}, minmax(0, 1fr))` }

  return (
    <div ref={box} data-stage="" data-scroll="" role="group" aria-label={days.length === 1 ? 'Day' : 'Week'} className="min-h-0 flex-1 overflow-y-auto rounded border border-neutral-200 dark:border-neutral-800">
      <div data-scroll-top="" className="sticky top-0 z-20 grid border-b border-neutral-300 bg-white dark:border-neutral-700 dark:bg-neutral-950" style={grid}>
        <div />
        {days.map((d) => (
          <div key={d} className="border-l border-neutral-200 py-1 text-center dark:border-neutral-800">
            <button type="button" aria-label={longDay(d)} aria-current={d === today ? 'date' : undefined} onClick={() => onDay(d)} className="rounded px-1 text-xs text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800">
              {dateText(d, { weekday: 'short' })}
              <span className={`mx-auto flex h-7 w-7 items-center justify-center rounded-full text-base ${d === today ? 'bg-blue-600 font-semibold text-white' : 'text-neutral-900 dark:text-neutral-100'}`}>{Number(d.slice(8))}</span>
            </button>
          </div>
        ))}
        <div className="px-1 pt-0.5 text-right text-xs text-neutral-500">All day</div>
        {days.map((d, i) => (
          <div key={d} data-drop="lane" data-day={d} className="max-h-32 min-h-7 space-y-px overflow-y-auto border-l border-neutral-200 pb-2 dark:border-neutral-800">
            {above[i].map((s, line) => (s ? <Chip key={s.item.key} item={s.item} first={s.first} last={s.last} held={s.item.key === heldKey} onOpen={onOpen} /> : <div key={line} className="h-5" />))}
          </div>
        ))}
      </div>
      <div className="grid" style={{ ...grid, height: HOUR * 24 }}>
        <div aria-hidden="true" className="relative">
          {Array.from({ length: 23 }, (_, h) => (
            <span key={h} className="absolute right-1.5 -translate-y-1/2 text-xs text-neutral-500" style={{ top: (h + 1) * HOUR }}>{minLabel((h + 1) * 60).replace(':00', '')}</span>
          ))}
        </div>
        {days.map((d, i) => {
          const part = ghost && partOn(ghost, d)
          return (
            <div
              key={d}
              data-drop="time"
              data-day={d}
              data-testid={`hours-${d}`}
              className="hour-lines relative border-l border-neutral-200 dark:border-neutral-800"
            >
              {inDay[i].map(({ item, from, to, left, width }) => (
                <Block key={item.key} item={item} box={{ top: px(from), height: px(to - from), left, width }} tail={to < 1440 || (item.min as number) + item.minutes === 1440} held={item.key === heldKey} onOpen={onOpen} />
              ))}
              {part && <Block item={ghost} box={{ top: px(part.from), height: px(part.to - part.from), left: 0, width: 1 }} ghost onOpen={onOpen} />}
              {d === today && (
                <div role="presentation" data-testid="now" className="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-red-600 dark:bg-red-500" style={{ top: px(now) }}>
                  <span className="absolute -left-1 -top-[3px] h-2 w-2 rounded-full bg-red-600 dark:bg-red-500" />
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

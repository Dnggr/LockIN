import type { DateStr } from '../tasks/dates'
import { longDay } from './dateText'
import { inLane, onDay, rangeLabel, minLabel, type Item } from './items'

/** The days that have something, as a list. */
export function Agenda({ days, items, today, onOpen, onDay: openDay, onMore }: {
  days: DateStr[]; items: Item[]; today: DateStr; onOpen(item: Item): void; onDay(day: DateStr): void; onMore(): void
}) {
  const full = days.map((day) => ({ day, list: items.filter((i) => (inLane(i) ? onDay(i, day) : i.date === day)) })).filter((d) => d.list.length > 0)
  const when = (i: Item) => (i.kind === 'deadline' ? 'Deadline' : inLane(i) ? (i.hint !== null ? minLabel(i.hint) : i.kind === 'task' ? 'Task' : 'All day') : rangeLabel(i.min as number, i.minutes))
  return (
    <div data-stage="" role="group" aria-label="Agenda" className="min-h-0 flex-1 overflow-y-auto">
      {full.length === 0 && <p className="py-6 text-neutral-500">Nothing planned in these {days.length} days.</p>}
      {full.map(({ day, list }) => (
        <section key={day} aria-label={longDay(day)} className="border-b border-neutral-200 py-2 md:flex md:gap-4 dark:border-neutral-800">
          <h3 className="shrink-0 pt-1 text-sm font-semibold md:w-52">
            <button type="button" onClick={() => openDay(day)} className={`text-left hover:underline ${day === today ? 'text-blue-600 dark:text-blue-400' : ''}`}>{day === today ? `Today, ${longDay(day)}` : longDay(day)}</button>
          </h3>
          <ul className="min-w-0 flex-1">
            {list.map((i) => (
              <li key={i.key}>
                <button type="button" onClick={() => onOpen(i)} className="flex w-full items-baseline gap-3 rounded px-2 py-1.5 text-left text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800">
                  <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 ${i.kind === 'event' ? 'rounded-full' : 'rounded-sm'}`} style={{ backgroundColor: i.color }} />
                  <span className="w-40 shrink-0 text-xs text-neutral-600 dark:text-neutral-400">{when(i)}</span>
                  <span className={`min-w-0 flex-1 truncate ${i.done ? 'line-through opacity-60' : ''}`}>{i.title}{i.event?.place && <span className="text-neutral-500">, {i.event.place}</span>}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <button type="button" onClick={onMore} className="my-3 rounded border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800">Show more days</button>
    </div>
  )
}

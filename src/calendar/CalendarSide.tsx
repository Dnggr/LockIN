import { useState } from 'react'
import { addMonthsClamped, monthGrid, type DateStr } from '../tasks/dates'
import { TASKS_ID, type Calendar } from './calendars'
import { CalendarDialog } from './CalendarDialog'
import { COLORS } from './colors'
import { dateText, longDay } from './dateText'
import { btn } from './Dialog'
import { saveCalendar } from './eventsRepo'
import { useEventsStore } from './eventsStore'
import { IcsDialog } from './IcsDialog'
import type { Item } from './items'

function MiniMonth({ focused, today, weekStart, onDay }: { focused: DateStr; today: DateStr; weekStart: 0 | 1; onDay(d: DateStr): void }) {
  const [shown, setShown] = useState(focused)
  const [seen, setSeen] = useState(focused)
  if (seen !== focused) {
    setSeen(focused)
    setShown(focused)
  }
  const grid = monthGrid(Number(shown.slice(0, 4)), Number(shown.slice(5, 7)) - 1, weekStart)
  const arrow = 'rounded px-2 hover:bg-neutral-200 dark:hover:bg-neutral-800'
  return (
    <div role="group" aria-label="Go to a day" className="text-xs">
      <div className="mb-1 flex items-center justify-between text-sm font-medium">
        <button type="button" aria-label="Earlier month" onClick={() => setShown(addMonthsClamped(shown, -1, 1))} className={arrow}>‹</button>
        {dateText(shown, { month: 'long', year: 'numeric' })}
        <button type="button" aria-label="Later month" onClick={() => setShown(addMonthsClamped(shown, 1, 1))} className={arrow}>›</button>
      </div>
      <div className="grid grid-cols-7 text-center">
        {grid[0].map((d) => <span key={d} aria-hidden="true" className="py-0.5 text-neutral-500">{dateText(d, { weekday: 'narrow' })}</span>)}
        {grid.flat().map((d) => (
          <button key={d} type="button" aria-label={`Go to ${longDay(d)}`} aria-current={d === today ? 'date' : undefined} onClick={() => onDay(d)} className={`rounded-full py-1 ${d === today ? 'bg-blue-600 font-semibold text-white' : d === focused ? 'bg-neutral-200 dark:bg-neutral-700' : 'hover:bg-neutral-200 dark:hover:bg-neutral-800'} ${d.slice(0, 7) === shown.slice(0, 7) || d === today ? '' : 'text-neutral-500'}`}>
            {Number(d.slice(8))}
          </button>
        ))}
      </div>
    </div>
  )
}

function CalendarRow({ calendar, onEdit }: { calendar: Calendar; onEdit(): void }) {
  return (
    <li className="group flex items-center gap-2 rounded px-1 py-0.5 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800">
      <label className="flex min-w-0 flex-1 items-center gap-2">
        <input type="checkbox" checked={!calendar.hidden} onChange={(e) => saveCalendar(useEventsStore.getState().ctx(), calendar.id, { hidden: !e.target.checked })} style={{ accentColor: COLORS[calendar.color].hex }} />
        <span className="truncate">{calendar.name}</span>
      </label>
      <button type="button" aria-label={`Edit ${calendar.name}`} onClick={onEdit} className="rounded px-1.5 text-neutral-500 hover:bg-neutral-200 dark:hover:bg-neutral-700">
        <span aria-hidden="true" className="inline-block h-3 w-3 rounded-full align-middle" style={{ backgroundColor: COLORS[calendar.color].hex }} />
      </button>
    </li>
  )
}

/** Beside the calendar on a wide window, in a dialog on a phone. */
export function CalendarSide({ focused, today, weekStart, onDay, plan, onOpen }: {
  focused: DateStr; today: DateStr; weekStart: 0 | 1; onDay(d: DateStr): void
  /** Tasks that can be dragged onto an hour. */
  plan: Item[]
  onOpen(item: Item): void
}) {
  const calendars = useEventsStore((s) => s.calendars)
  const [editing, setEditing] = useState<Calendar | 'new' | null>(null)
  const [importing, setImporting] = useState(false)
  const tasks = calendars.find((c) => c.id === TASKS_ID)
  return (
    <div className="space-y-5">
      <MiniMonth focused={focused} today={today} weekStart={weekStart} onDay={onDay} />
      <section aria-label="Calendars">
        <h2 className="mb-1 text-sm font-semibold">Calendars</h2>
        <ul>
          {calendars.map((c) => <CalendarRow key={c.id} calendar={c} onEdit={() => setEditing(c)} />)}
        </ul>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" onClick={() => setEditing('new')} className={btn}>Add calendar</button>
          <button type="button" onClick={() => setImporting(true)} className={btn}>Import</button>
        </div>
      </section>
      {tasks && !tasks.hidden && plan.length > 0 && (
        <section aria-label="Tasks to plan">
          <h2 className="text-sm font-semibold">Tasks to plan</h2>
          <p className="mb-1 text-xs text-neutral-500">Drag one onto a day or an hour.</p>
          <ul className="space-y-1">
            {plan.map((i) => (
              <li key={i.key}>
                <button type="button" data-key={i.key} onClick={() => onOpen(i)} className="block w-full cursor-grab touch-manipulation select-none truncate rounded border border-neutral-300 px-2 py-1 text-left text-sm hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800">{i.title}</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {editing && <CalendarDialog calendar={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {importing && <IcsDialog onClose={() => setImporting(false)} />}
    </div>
  )
}

import { useId, useState } from 'react'
import { daysBetween } from '../tasks/dates'
import { calendarOf, TASKS_ID, type Calendar } from './calendars'
import { ColorPicker } from './ColorPicker'
import { DateField, TimeField } from './DateField'
import { btn, Dialog, field, main } from './Dialog'
import type { Scope } from './eventEdits'
import { atMinute, DAY_MIN, lastDay, MAX_REMINDERS, toMin, toTime, type CalEvent, type EventFields } from './eventModel'
import { EVENT_TITLE_MAX } from './eventsRepo'
import { RuleField } from './RuleField'
import { formatRule, nthFor, parseRule, shiftRule } from './rrule'

const TIMED: [number, string][] = [[0, 'At the start'], [5, '5 minutes before'], [10, '10 minutes before'], [15, '15 minutes before'], [30, '30 minutes before'], [60, '1 hour before'], [120, '2 hours before'], [1440, '1 day before'], [2880, '2 days before'], [10080, '1 week before']]
const ALL_DAY: [number, string][] = [[-540, 'On the day at 9:00 AM'], [420, 'The day before at 5:00 PM'], [900, 'The day before at 9:00 AM'], [2340, '2 days before at 9:00 AM'], [9540, '1 week before at 9:00 AM']]
export const DEFAULT_REMINDER = 30
/** 9:00 on the day. */
export const ALL_DAY_REMINDER = -540

function reminderText(min: number): string {
  if (min < 0) return `${-min} minutes after the start`
  if (min % 1440 === 0) return `${min / 1440} days before`
  return min % 60 === 0 ? `${min / 60} hours before` : `${min} minutes before`
}

const Row = ({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }) => (
  <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:gap-3">
    {htmlFor ? <label htmlFor={htmlFor} className="w-20 shrink-0 text-sm text-neutral-600 sm:pt-1.5 dark:text-neutral-400">{label}</label>
      : <span className="w-20 shrink-0 text-sm text-neutral-600 sm:pt-1.5 dark:text-neutral-400">{label}</span>}
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{children}</div>
  </div>
)

/**
 * Makes or changes an event. `initial` is what it holds on the day looked at. `onSave` gets what changed (everything
 * for a new one) and which of a repeating event the change may be for.
 */
export function EventDialog({ event, initial, calendars, onSave, onDelete, onDuplicate, onTask, onClose }: {
  event: CalEvent | null
  initial: EventFields
  calendars: Calendar[]
  onSave(patch: Partial<EventFields>, scopes: Scope[]): void
  onDelete?(): void
  onDuplicate?(fields: EventFields): void
  /** Only for a new one: make it a task instead. */
  onTask?(fields: EventFields): void
  onClose(): void
}) {
  const id = useId()
  const [f, setF] = useState(initial)
  const [ruleTouched, setRuleTouched] = useState(false)
  const [asking, setAsking] = useState(false)
  // Whole days in its length. Only the end date changes it: while an end time is typed (1, then 11) it must not add up.
  const [whole, setWhole] = useState(Math.floor(initial.minutes / DAY_MIN))
  const own = calendars.filter((c) => c.id !== TASKS_ID)
  const calendar = calendarOf(calendars, f.calendarId)
  const stored = parseRule(initial.rrule)
  // Until the repeat itself is changed it follows the day, as it will when saved.
  const rule = ruleTouched ? parseRule(f.rrule) : stored && shiftRule(stored, daysBetween(initial.date, f.date), f.date)
  const set = (patch: Partial<EventFields>) => setF((x) => ({ ...x, ...patch }))
  const setDate = (date: string) => {
    const r = ruleTouched ? parseRule(f.rrule) : null
    set({ date, ...(r?.nth ? { rrule: formatRule({ ...r, nth: nthFor(date) }) } : {}) })
  }
  const allDay = f.time === null
  const end = allDay ? null : atMinute(f.date, toMin(f.time as string) + f.minutes)
  // An end before the start: past midnight, as 10 PM to 1 AM is meant.
  const setEndTime = (time: string) => set({ minutes: whole * DAY_MIN + ((toMin(time) - toMin(f.time as string) + DAY_MIN) % DAY_MIN) || DAY_MIN })
  const setEndDate = (date: string) => {
    const long = daysBetween(f.date, date) * DAY_MIN + end!.min - toMin(f.time as string)
    const minutes = long > 0 ? long : long + DAY_MIN
    setWhole(Math.floor(minutes / DAY_MIN))
    set({ minutes })
  }
  const changes = (Object.keys(f) as (keyof EventFields)[]).filter((k) => (k === 'rrule' ? ruleTouched && f.rrule !== initial.rrule : JSON.stringify(f[k]) !== JSON.stringify(initial[k])))
  const close = () => (changes.length > 0 && !asking ? setAsking(true) : onClose())
  const save = () => {
    if (!event) return onSave(f, ['all'])
    if (changes.length === 0) return onClose()
    onSave(Object.fromEntries(changes.map((k) => [k, f[k]])), changes.includes('rrule') ? ['later', 'all'] : ['one', 'later', 'all'])
  }
  const choices = allDay ? ALL_DAY : TIMED

  return (
    <Dialog label={event ? 'Edit event' : 'New event'} onClose={close}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save() }}>
        <input data-autofocus="" aria-label="Event title" placeholder="Add a title" maxLength={EVENT_TITLE_MAX} value={f.title} onChange={(e) => set({ title: e.target.value })} className={`${field} w-full text-base`} />
        <Row label="When">
          <DateField label="Start date" value={f.date} onChange={setDate} />
          {!allDay && <TimeField label="Start time" value={f.time as string} onChange={(time) => set({ time })} />}
          <span className="text-sm">to</span>
          {allDay ? <DateField label="End date" value={lastDay(f)} min={f.date} onChange={(d) => set({ days: daysBetween(f.date, d) + 1 })} /> : (
            <>
              <DateField label="End date" value={end!.date} min={f.date} onChange={setEndDate} />
              <TimeField label="End time" value={toTime(end!.min)} onChange={setEndTime} />
            </>
          )}
          <label className="flex items-center gap-1.5 text-sm">
            <input
              type="checkbox"
              checked={allDay}
              onChange={(e) => {
                if (!e.target.checked) setWhole(f.days > 1 ? f.days - 1 : initial.time ? Math.floor(initial.minutes / DAY_MIN) : 0)
                set(e.target.checked
                ? { time: null, days: daysBetween(f.date, lastDay(f)) + 1, reminders: [] }
                : { time: initial.time ?? '09:00', minutes: f.days > 1 ? (f.days - 1) * DAY_MIN + 60 : initial.time ? initial.minutes : 60, reminders: [DEFAULT_REMINDER] })
              }}
            />
            All day
          </label>
        </Row>
        <Row label="Repeat" htmlFor={`${id}-repeat`}>
          <RuleField id={`${id}-repeat`} value={rule} date={f.date} onChange={(r) => { setRuleTouched(true); set({ rrule: r && formatRule(r) }) }} />
        </Row>
        <Row label="Place" htmlFor={`${id}-place`}>
          <input id={`${id}-place`} maxLength={500} value={f.place} onChange={(e) => set({ place: e.target.value })} className={`${field} w-full`} />
        </Row>
        <Row label="Calendar" htmlFor={`${id}-calendar`}>
          <select id={`${id}-calendar`} value={calendar.id} onChange={(e) => set({ calendarId: e.target.value })} className={field}>
            {own.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Row>
        <Row label="Color"><ColorPicker value={f.color} own={calendar.color} onChange={(color) => set({ color })} /></Row>
        <Row label="Reminders">
          <div className="w-full space-y-1.5">
            {f.reminders.map((r, i) => (
              <div key={i} className="flex gap-2">
                <select aria-label={`Reminder ${i + 1}`} value={r} onChange={(e) => set({ reminders: f.reminders.map((x, n) => (n === i ? Number(e.target.value) : x)) })} className={field}>
                  {!choices.some(([m]) => m === r) && <option value={r}>{reminderText(r)}</option>}
                  {choices.map(([m, text]) => <option key={m} value={m}>{text}</option>)}
                </select>
                <button type="button" aria-label={`Remove reminder ${i + 1}`} onClick={() => set({ reminders: f.reminders.filter((_, n) => n !== i) })} className={btn}>×</button>
              </div>
            ))}
            {f.reminders.length < MAX_REMINDERS && (
              <button type="button" onClick={() => set({ reminders: [...f.reminders, choices.map(([m]) => m).find((m) => !f.reminders.includes(m) && (allDay || m >= 10)) ?? choices[0][0]] })} className={btn}>Add a reminder</button>
            )}
          </div>
        </Row>
        <Row label="Notes" htmlFor={`${id}-notes`}>
          <textarea id={`${id}-notes`} rows={3} maxLength={20_000} value={f.notes} onChange={(e) => set({ notes: e.target.value })} className={`${field} w-full`} />
        </Row>
        {asking ? (
          <div role="alert" className="flex flex-wrap items-center justify-end gap-2 pt-1 text-sm">
            <span className="mr-auto">Leave without saving?</span>
            <button type="button" autoFocus onClick={() => setAsking(false)} className={btn}>Keep editing</button>
            <button type="button" onClick={onClose} className={btn}>Leave</button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {onDelete && <button type="button" onClick={onDelete} className={`${btn} text-red-700 dark:text-red-400`}>Delete</button>}
            {onDuplicate && <button type="button" onClick={() => onDuplicate({ ...f, rrule: null })} className={btn}>Duplicate</button>}
            {onTask && <button type="button" onClick={() => onTask(f)} className={btn}>Make it a task</button>}
            <span className="flex-1" />
            <button type="button" onClick={close} className={btn}>Cancel</button>
            <button type="submit" className={main}>Save</button>
          </div>
        )}
      </form>
    </Dialog>
  )
}

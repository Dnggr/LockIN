import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { usePrefsStore } from '../settings/prefsStore'
import { addDays, addMonthsClamped, monthGrid, weekDays, type DateStr } from '../tasks/dates'
import { REMINDER_CLEARED, taskDay } from '../tasks/taskModel'
import { useTasksStore } from '../tasks/tasksStore'
import { useToday } from '../tasks/useToday'
import { showToast } from '../ui/toast'
import { Agenda } from './Agenda'
import { calendarOf, TASKS_ID } from './calendars'
import { CalendarSide } from './CalendarSide'
import { COLORS } from './colors'
import { commitTask, commitWrites } from './commit'
import { dateText, longDay } from './dateText'
import { btn, Dialog, main } from './Dialog'
import { clicked, eventPatch, taskPatch, type When } from './drag'
import { ALL_DAY_REMINDER, DEFAULT_REMINDER, EventDialog } from './EventDialog'
import { planDelete, planEdit, repeats, type Scope, type Write } from './eventEdits'
import type { CalEvent, EventFields } from './eventModel'
import { newEvent, newEventId } from './eventsRepo'
import { useEventsStore } from './eventsStore'
import { calendarItems, eventItem, taskItem, type Item } from './items'
import { MonthGrid } from './MonthGrid'
import { QuickEvent } from './QuickEvent'
import { fitRule, formatRule, parseRule } from './rrule'
import { ScopeDialog } from './ScopeDialog'
import { TimeGrid } from './TimeGrid'
import { useCalendarMotion } from './useCalendarMotion'
import { clickSpot, useGridDrag } from './useGridDrag'

const VIEWS = ['day', 'week', 'month', 'agenda'] as const
type View = (typeof VIEWS)[number]
const AGENDA_DAYS = 30
const PLAN_MAX = 30

const validDay = (d: string | null): d is DateStr => d !== null && /^\d{4}-\d{2}-\d{2}$/.test(d) && addDays(d, 0) === d
const capital = (s: string) => s[0].toUpperCase() + s.slice(1)

interface Asked { verb: 'Change' | 'Delete'; scopes: Scope[]; run(scope: Scope): void; ghost?: Item }

/** The event as it is on `date`: what the form shows and a drag starts from. */
const fieldsOn = ({ title, notes, place, calendarId, color, time, minutes, days, rrule, reminders }: CalEvent, date: DateStr): EventFields =>
  ({ title, notes, place, calendarId, color, date, time, minutes, days, rrule, reminders })

/** Onto or off the hours, "30 minutes before" would mean 11:30 the night before: it gets the usual reminder of its new kind. */
function dropPatch(event: CalEvent, when: When): Partial<EventFields> {
  const patch = eventPatch(when)
  if ((event.time === null) === (when.min === null) || event.reminders.length === 0) return patch
  return { ...patch, reminders: [when.min === null ? ALL_DAY_REMINDER : DEFAULT_REMINDER] }
}

export function CalendarView() {
  const [search, setSearch] = useSearchParams()
  const navigate = useNavigate()
  const today = useToday()
  const { weekStart, parkinsonPct } = usePrefsStore((s) => s.prefs)
  const tasks = useTasksStore((s) => s.tasks)
  const { events, calendars, loaded } = useEventsStore()
  // Seven columns are narrow on a phone, so it starts with one day.
  const [phone] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 767px)').matches)
  const asked = search.get('view') as View
  const view: View = VIEWS.includes(asked) ? asked : phone ? 'day' : 'month'
  const focused = validDay(search.get('d')) ? (search.get('d') as DateStr) : today
  const [extra, setExtra] = useState(0)
  const [form, setForm] = useState<{ event: CalEvent | null; fields: EventFields } | null>(null)
  const [ask, setAsk] = useState<Asked | null>(null)
  const [side, setSide] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  const go = (next: { view?: View; d?: DateStr }) => {
    setExtra(0)
    setSearch((p) => { p.set('view', next.view ?? view); p.set('d', next.d ?? focused); return p })
  }

  const days = useMemo((): DateStr[] => {
    if (view === 'day') return [focused]
    if (view === 'week') return weekDays(focused, weekStart)
    if (view === 'agenda') return Array.from({ length: AGENDA_DAYS * (extra + 1) }, (_, i) => addDays(focused, i))
    return monthGrid(Number(focused.slice(0, 4)), Number(focused.slice(5, 7)) - 1, weekStart).flat()
  }, [view, focused, weekStart, extra])
  const items = useMemo(() => calendarItems(events, calendars, tasks, days[0], days[days.length - 1]), [events, calendars, tasks, days])
  useCalendarMotion(root, view, days, items, loaded)
  const plan = useMemo(() => {
    const color = COLORS[calendars.find((c) => c.id === TASKS_ID)?.color ?? 'blueberry'].hex
    return tasks
      .filter((t) => t.deletedAt === null && t.status === 'open' && (taskDay(t) ?? '') < today)
      .sort((a, b) => b.priority - a.priority || b.updatedAt - a.updatedAt)
      .slice(0, PLAN_MAX)
      // Its own day, for one that is late; the key differs so that both places can show it.
      .map((t) => ({ ...taskItem(t, taskDay(t) ?? today, color), key: `plan:${t.id}`, min: null }))
  }, [tasks, calendars, today])

  const blank = (when: When, title = ''): EventFields => {
    const own = calendars.filter((c) => c.id !== TASKS_ID)
    const last = localStorage.getItem('lockin.lastCalendar') ?? ''
    // Not into a calendar that is not shown: it would seem to vanish.
    const calendar = own.find((c) => c.id === last && !c.hidden) ?? own.find((c) => !c.hidden) ?? own[0]
    return { title, notes: '', place: '', calendarId: calendar.id, color: null, ...eventPatch(when), rrule: null, reminders: when.min === null ? [] : [DEFAULT_REMINDER] }
  }
  const create = (fields: EventFields) => {
    localStorage.setItem('lockin.lastCalendar', fields.calendarId)
    const rule = parseRule(fields.rrule)
    // "Every Monday" set up on a Wednesday starts next Monday.
    const fit = rule && fitRule(fields.date, rule)
    const date = fit ? fit.date : fields.date
    commitWrites([{ id: newEventId(useEventsStore.getState().ctx()), set: newEvent({ ...fields, date, rrule: fit ? formatRule(fit.rule) : null }) }], `Event added: ${dateText(date, { weekday: 'short', month: 'short', day: 'numeric' })}`)
  }

  /** At once for a single event; a repeating one asks first which ones. */
  const change = (event: CalEvent, date: DateStr, patch: Partial<EventFields>, scopes: Scope[], ghost?: Item) => {
    const run = (scope: Scope) => {
      const { events: all, ctx } = useEventsStore.getState()
      commitWrites(planEdit(all, event, date, patch, scope, () => newEventId(ctx())), 'Event changed.')
      setAsk(null)
      setForm(null)
    }
    if (repeats(event)) setAsk({ verb: 'Change', scopes, run, ghost })
    else run('all')
  }
  const remove = (event: CalEvent, date: DateStr) => {
    const run = (scope: Scope) => {
      const writes: Write[] = planDelete(useEventsStore.getState().events, event, date, scope, Date.now())
      commitWrites(writes, 'Event deleted.')
      setAsk(null)
      setForm(null)
    }
    if (repeats(event)) setAsk({ verb: 'Delete', scopes: ['one', 'later', 'all'], run })
    else run('all')
  }

  const open = (item: Item) => {
    if (item.event) setForm({ event: item.event, fields: fieldsOn(item.event, item.date) })
    else navigate(`/tasks/${item.task!.id}`)
  }
  const held = useGridDrag(root, {
    find: (key) => {
      const item = items.find((i) => i.key === key) ?? plan.find((i) => i.key === key)
      return item?.kind === 'deadline' ? undefined : item
    },
    onCreate: (when) => setForm({ event: null, fields: blank(when) }),
    onMove: (item, when) => {
      const text = dateText(when.date, { weekday: 'short', month: 'short', day: 'numeric' })
      if (item.task) {
        const patch = taskPatch(item.task, when, parkinsonPct)
        if (Object.keys(patch).length === 0) return
        const cleared = item.task.reminderAt !== null && patch.reminderAt === null
        commitTask(item.task, patch, cleared ? REMINDER_CLEARED : `Planned for ${text}.`)
      } else if (item.event) change(item.event, item.date, dropPatch(item.event, when), ['one', 'later', 'all'], { ...item, ...when, key: 'ghost' })
    },
  })

  // From a reminder: the address names the event. Opened once, then taken out of the address.
  const wanted = search.get('event')
  useEffect(() => {
    if (wanted === null || !loaded) return
    const event = events.find((e) => e.id === wanted && e.deletedAt === null)
    if (event) setForm({ event, fields: fieldsOn(event, event.rrule ? focused : event.date) })
    else showToast('This event is not there any more.')
    setSearch((p) => { p.delete('event'); return p }, { replace: true })
  }, [wanted, loaded, events, focused, setSearch])

  const draft = held ?? (form && !form.event ? { item: null, when: { date: form.fields.date, min: form.fields.time === null ? null : Number(form.fields.time.slice(0, 2)) * 60 + Number(form.fields.time.slice(3)), minutes: form.fields.minutes, days: form.fields.days } } : null)
  const ghost: Item | null = ask?.ghost ?? (draft && {
    ...(draft.item ?? eventItem({ ...newEvent(blank(draft.when)), id: 'new', updatedAt: 0 }, draft.when.date, calendars)), ...draft.when, key: 'ghost',
  })
  const heldKey = held?.item?.key ?? null

  const unit = view === 'agenda' ? `${AGENDA_DAYS} days` : view
  const step = (n: 1 | -1) => go({ d: view === 'month' ? addMonthsClamped(focused, n) : addDays(focused, n * (view === 'day' ? 1 : view === 'week' ? 7 : AGENDA_DAYS)) })
  const short = (d: DateStr) => dateText(d, { month: 'short', day: 'numeric' })
  const title = view === 'month' ? dateText(focused, { month: 'long', year: 'numeric' })
    : view === 'day' ? longDay(focused)
    : `${short(days[0])} to ${short(days[days.length - 1])}`
  const openDay = (d: DateStr) => { setSide(false); go({ view: 'day', d }) }
  const shared = { items, today, onOpen: open, onDay: openDay }
  const sideProps = { focused, today, weekStart, plan, onOpen: open }

  return (
    <div
      ref={root}
      // Clipped: days that slide in must not make the page scroll sideways.
      className="flex h-full min-h-0 flex-col gap-2 overflow-x-clip px-2 py-3 md:px-4"
      onClick={(e) => { const spot = clickSpot(e); if (spot && !form && !ask) setForm({ event: null, fields: blank(clicked(spot)) }) }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="sr-only">Calendar</h1>
        <button type="button" onClick={() => setForm({ event: null, fields: blank({ date: focused, min: Math.min(23, new Date().getHours() + 1) * 60, minutes: 60, days: 1 }) })} className={main}>New event</button>
        <div className="flex items-center gap-1">
          <button type="button" aria-label={`Previous ${unit}`} onClick={() => step(-1)} className={btn}>‹</button>
          <button type="button" onClick={() => go({ d: today })} className={btn}>Today</button>
          <button type="button" aria-label={`Next ${unit}`} onClick={() => step(1)} className={btn}>›</button>
        </div>
        <h2 aria-live="polite" className="min-w-0 truncate text-lg font-semibold">{title}</h2>
        <div role="group" aria-label="View" className="flex gap-1 md:ml-auto">
          {VIEWS.map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => go({ view: v })} className={`${btn} ${view === v ? 'border-blue-600 bg-blue-50 dark:bg-blue-950' : ''}`}>{capital(v)}</button>
          ))}
        </div>
        <button type="button" onClick={() => setSide(true)} className={`${btn} lg:hidden`}>Calendars</button>
      </div>
      <QuickEvent
        onAdd={(p) => { create({ ...blank({ date: p.date, min: p.time === null ? null : 0, minutes: 60, days: 1 }), ...p }); if (view !== 'agenda' && !days.includes(p.date)) go({ d: p.date }) }}
        onOpen={(text) => setForm({ event: null, fields: blank({ date: focused, min: 540, minutes: 60, days: 1 }, text) })}
      />
      <div className="flex min-h-0 flex-1 gap-4">
        <aside aria-label="Calendar list" className="hidden w-56 shrink-0 overflow-y-auto pr-1 lg:block">
          <CalendarSide {...sideProps} onDay={(d) => go({ d })} />
        </aside>
        {view === 'month' ? <MonthGrid {...shared} grid={Array.from({ length: 6 }, (_, w) => days.slice(w * 7, w * 7 + 7))} month={focused.slice(0, 7)} heldKey={heldKey} ghost={ghost} />
          : view === 'agenda' ? <Agenda {...shared} days={days} onMore={() => setExtra((n) => n + 1)} />
          : <TimeGrid key={view} {...shared} days={days} heldKey={heldKey} ghost={ghost} />}
      </div>

      {side && (
        <Dialog label="Calendars and days" onClose={() => setSide(false)}>
          <CalendarSide {...sideProps} onDay={(d) => { setSide(false); go({ d }) }} />
          <div className="mt-4 flex justify-end"><button type="button" onClick={() => setSide(false)} className={btn}>Close</button></div>
        </Dialog>
      )}
      {form && !ask?.ghost && (
        <EventDialog
          key={form.event?.id ?? 'new'}
          event={form.event}
          initial={{ ...form.fields, calendarId: calendarOf(calendars, form.fields.calendarId).id }}
          calendars={calendars}
          onClose={() => setForm(null)}
          onSave={(patch, scopes) => {
            if (form.event) return change(form.event, form.fields.date, patch, scopes)
            create(patch as EventFields)
            setForm(null)
          }}
          {...(form.event ? {
            onDelete: () => remove(form.event!, form.fields.date),
            onDuplicate: (fields: EventFields) => { create(fields); setForm(null) },
          } : {
            onTask: (fields: EventFields) => navigate(`/tasks/new?deadline=${fields.date}${fields.title.trim() ? `&title=${encodeURIComponent(fields.title.trim())}` : ''}`),
          })}
        />
      )}
      {ask && <ScopeDialog verb={ask.verb} scopes={ask.scopes} onPick={ask.run} onClose={() => setAsk(null)} />}
    </div>
  )
}

import { addDays, daysBetween, type DateStr } from '../tasks/dates'
import type { CalEvent, EventFields } from './eventModel'
import { dayOfWeek } from '../tasks/repeat'
import { countBefore, fitRule, formatRule, mover, parseRule, shiftRule, type Rule } from './rrule'

export type Scope = 'one' | 'later' | 'all'
export type StoredFields = Omit<CalEvent, 'id' | 'updatedAt'>

/** One document to write: whole values for the fields in `set`, and single days of `skips`. */
export interface Write { id: string; set?: Partial<StoredFields>; skip?: Record<DateStr, boolean>; /** `set` is all of it: nothing of an older document with this id stays. */ whole?: boolean }

const isSeries = (e: CalEvent) => parseRule(e.rrule) !== null
export const repeats = isSeries

const fieldsOf = ({ id: _i, updatedAt: _u, undoTrashed: _t, ...rest }: CalEvent): StoredFields => rest
const sameRule = (a: string | null, b: string | null) => {
  const [x, y] = [parseRule(a), parseRule(b)]
  return x && y ? formatRule(x) === formatRule(y) : x === y
}
const moveSkips = (skips: CalEvent['skips'], move: (d: DateStr) => DateStr, from?: DateStr): CalEvent['skips'] =>
  Object.fromEntries(Object.keys(skips).filter((d) => from === undefined || d >= from).map((d) => [move(d), true]))
const until = (rule: Rule, day: DateStr): string => formatRule({ ...rule, count: null, until: addDays(day, -1) })

/** The changed occurrences of a series, from a day on. */
const ownOnes = (all: CalEvent[], id: string, from = '') =>
  all.filter((e) => e.seriesId === id && e.deletedAt === null && (e.seriesDay ?? '') >= from)

/**
 * The writes for a change to the occurrence on `date`. `next` holds what changes, its `date` being the new day of
 * that occurrence. A series that moves takes its weekdays, its skipped days and its end along.
 */
export function planEdit(all: CalEvent[], event: CalEvent, date: DateStr, next: Partial<EventFields>, scope: Scope, newId: () => string): Write[] {
  const rule = parseRule(event.rrule)
  if (!rule) {
    const starts = next.rrule ? parseRule(next.rrule) : null
    const fit = starts && fitRule(next.date ?? event.date, starts)
    return [{ id: event.id, set: { ...next, ...(fit ? { date: fit.date, rrule: formatRule(fit.rule) } : {}) } }]
  }
  if (scope === 'one') {
    // After the series was moved, the name can belong to the changed one of another day.
    const own = all.find((e) => e.id === `${event.id}_${date}`)
    const id = own && own.seriesDay !== date ? newId() : `${event.id}_${date}`
    return [
      { id, set: { ...fieldsOf(event), date, ...next, rrule: null, skips: {}, seriesId: event.id, seriesDay: date, deletedAt: null, undoTrashed: false } },
      { id: event.id, skip: { [date]: true } },
    ]
  }

  const target = next.date ?? date
  const by = daysBetween(date, target)
  const changed = next.rrule !== undefined && !sameRule(next.rrule, event.rrule)
  const first = countBefore(event.date, rule, date) === 0
  if (scope === 'all' || first) {
    // No longer repeating: what stays is the one the user was looking at.
    if (changed && next.rrule === null) return [{ id: event.id, set: { ...next, date: next.date ?? date, skips: {} } }]
    let to = changed ? parseRule(next.rrule)! : shiftRule(rule, by, target)
    // "Every week" was picked while looking at this day: it means this weekday, not the one the series began on.
    if (changed && to.freq === 'week' && !to.days) to = { ...to, days: [dayOfWeek(target)] }
    const { move, start } = mover(to, date, target)
    const fit = by === 0 && !changed ? { date: event.date, rule: to } : fitRule(start(event.date), to)
    return [
      { id: event.id, set: { ...next, date: fit.date, rrule: formatRule(fit.rule), ...(by === 0 ? {} : { skips: moveSkips(event.skips, move) }) } },
      ...(by === 0 ? [] : ownOnes(all, event.id).map((e) => ({ id: e.id, set: { seriesDay: move(e.seriesDay ?? e.date) } }))),
    ]
  }

  const id = newId()
  let rest: string | null
  let start = target
  let move = (d: DateStr) => addDays(d, by)
  if (changed) {
    const own = parseRule(next.rrule)
    const fit = own && fitRule(start, own)
    if (fit) start = fit.date
    rest = fit && formatRule(fit.rule)
  } else {
    const left = rule.count === null ? null : rule.count - countBefore(event.date, rule, date)
    const to = shiftRule({ ...rule, count: left }, by, target)
    move = mover(to, date, target).move
    rest = formatRule(to)
  }
  return [
    { id: event.id, set: { rrule: until(rule, date) } },
    { id, set: { ...fieldsOf(event), ...next, date: start, rrule: rest, skips: rest ? moveSkips(event.skips, move, date) : {}, seriesId: null, seriesDay: null, deletedAt: null } },
    ...ownOnes(all, event.id, date).map((e) => ({ id: e.id, set: { seriesId: id, seriesDay: move(e.seriesDay ?? e.date) } })),
  ]
}

export function planDelete(all: CalEvent[], event: CalEvent, date: DateStr, scope: Scope, now: number): Write[] {
  const rule = parseRule(event.rrule)
  const trash = (e: CalEvent): Write => ({ id: e.id, set: { deletedAt: now, undoTrashed: false } })
  if (!rule) return [trash(event)]
  if (scope === 'one') return [{ id: event.id, skip: { [date]: true } }]
  if (scope === 'all' || countBefore(event.date, rule, date) === 0) return [trash(event), ...ownOnes(all, event.id).map(trash)]
  return [{ id: event.id, set: { rrule: until(rule, date) } }, ...ownOnes(all, event.id, date).map(trash)]
}

/** The writes that take `writes` back, given the events as they were before them. */
export function undoWrites(writes: Write[], before: CalEvent[], now: number): Write[] {
  const byId = new Map(before.map((e) => [e.id, e]))
  return writes.map(({ id, set, skip }) => {
    const was = byId.get(id)
    if (!was) return { id, set: { deletedAt: now, undoTrashed: true } }
    const old = was as unknown as Record<string, unknown>
    return {
      id,
      ...(set ? { set: Object.fromEntries(Object.keys(set).map((k) => [k, old[k] ?? null])) as Partial<StoredFields> } : {}),
      ...(skip ? { skip: Object.fromEntries(Object.keys(skip).map((d) => [d, was.skips[d] === true])) } : {}),
    }
  })
}

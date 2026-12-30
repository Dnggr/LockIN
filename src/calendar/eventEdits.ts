import { addDays, daysBetween, type DateStr } from '../tasks/dates'
import type { CalEvent, EventFields } from './eventModel'
import { countBefore, firstDay, formatRule, parseRule, shiftRule, type Rule } from './rrule'

export type Scope = 'one' | 'later' | 'all'
export type StoredFields = Omit<CalEvent, 'id' | 'updatedAt'>

/** One document to write: whole values for the fields in `set`, and single days of `skips`. */
export interface Write { id: string; set?: Partial<StoredFields>; skip?: Record<DateStr, boolean> }

const isSeries = (e: CalEvent) => parseRule(e.rrule) !== null
export const repeats = isSeries

const fieldsOf = ({ id: _i, updatedAt: _u, undoTrashed: _t, ...rest }: CalEvent): StoredFields => rest
const sameRule = (a: string | null, b: string | null) => {
  const [x, y] = [parseRule(a), parseRule(b)]
  return x && y ? formatRule(x) === formatRule(y) : x === y
}
const shiftSkips = (skips: CalEvent['skips'], by: number, from?: DateStr): CalEvent['skips'] =>
  Object.fromEntries(Object.keys(skips).filter((d) => from === undefined || d >= from).map((d) => [addDays(d, by), true]))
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
    return [{ id: event.id, set: { ...next, ...(starts ? { date: firstDay(next.date ?? event.date, starts) } : {}) } }]
  }
  if (scope === 'one') {
    const id = `${event.id}_${date}`
    return [
      { id, set: { ...fieldsOf(event), date, ...next, rrule: null, skips: {}, seriesId: event.id, seriesDay: date, deletedAt: null } },
      { id: event.id, skip: { [date]: true } },
    ]
  }

  const by = daysBetween(date, next.date ?? date)
  const changed = next.rrule !== undefined && !sameRule(next.rrule, event.rrule)
  const first = countBefore(event.date, rule, date) === 0
  if (scope === 'all' || first) {
    // No longer repeating: what stays is the one the user was looking at.
    if (changed && next.rrule === null) return [{ id: event.id, set: { ...next, date: next.date ?? date, skips: {} } }]
    const own = changed ? parseRule(next.rrule) : null
    const moved = addDays(event.date, by)
    const start = own ? firstDay(moved, own) : moved
    return [
      {
        id: event.id,
        set: { ...next, date: start, rrule: own ? formatRule(own) : formatRule(shiftRule(rule, by, start)), ...(by === 0 ? {} : { skips: shiftSkips(event.skips, by) }) },
      },
      ...(by === 0 ? [] : ownOnes(all, event.id).map((e) => ({ id: e.id, set: { seriesDay: addDays(e.seriesDay ?? e.date, by) } }))),
    ]
  }

  const id = newId()
  let rest: string | null
  let start = next.date ?? date
  if (changed) {
    const own = parseRule(next.rrule)
    if (own) start = firstDay(start, own)
    rest = own && formatRule(own)
  } else {
    const left = rule.count === null ? null : rule.count - countBefore(event.date, rule, date)
    rest = formatRule(shiftRule({ ...rule, count: left }, by, start))
  }
  return [
    { id: event.id, set: { rrule: until(rule, date) } },
    { id, set: { ...fieldsOf(event), ...next, date: start, rrule: rest, skips: rest ? shiftSkips(event.skips, by, date) : {}, seriesId: null, seriesDay: null, deletedAt: null } },
    ...ownOnes(all, event.id, date).map((e) => ({ id: e.id, set: { seriesId: id, seriesDay: addDays(e.seriesDay ?? e.date, by) } })),
  ]
}

export function planDelete(all: CalEvent[], event: CalEvent, date: DateStr, scope: Scope, now: number): Write[] {
  const rule = parseRule(event.rrule)
  const trash = (e: CalEvent): Write => ({ id: e.id, set: { deletedAt: now } })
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

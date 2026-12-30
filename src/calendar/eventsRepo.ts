import { collection, deleteField, doc, serverTimestamp, setDoc, writeBatch, type DocumentData, type QueryDocumentSnapshot } from 'firebase/firestore'
import type { RepoCtx } from '../sync/collectionSync'
import { addDays, type DateStr } from '../tasks/dates'
import type { Calendar } from './calendars'
import { isColor } from './colors'
import type { StoredFields, Write } from './eventEdits'
import { MAX_REMINDERS, type CalEvent, type EventFields } from './eventModel'

export const EVENT_TITLE_MAX = 1000
/** Under Firestore's 500 writes in one commit. */
const BATCH = 400

const ref = (ctx: RepoCtx, kind: 'events' | 'calendars', id: string) => doc(ctx.db, 'users', ctx.uid, kind, id)
const stamp = () => ({ updatedAt: Date.now(), syncedAt: serverTimestamp() })

/** A new id, made here so that a plan can name the event before it is written. */
export const newEventId = (ctx: RepoCtx): string => doc(collection(ctx.db, 'users', ctx.uid, 'events')).id
export const newCalendarId = (ctx: RepoCtx): string => doc(collection(ctx.db, 'users', ctx.uid, 'calendars')).id

const clean = (set: Partial<StoredFields>): DocumentData => {
  const out: DocumentData = Object.fromEntries(Object.entries(set).filter(([, v]) => v !== undefined))
  if (typeof out.title === 'string') out.title = out.title.trim().slice(0, EVENT_TITLE_MAX)
  return out
}

/** Whole values for `set` (a map is replaced, not merged), single days for `skip`: skips from two devices both stay. */
export function writeEvents(ctx: RepoCtx, writes: Write[]): void {
  for (let i = 0; i < writes.length; i += BATCH) {
    const part = writes.slice(i, i + BATCH)
    // The batch is built inside the op: a committed batch cannot be committed again on Retry.
    ctx.run(() => {
      const batch = writeBatch(ctx.db)
      for (const { id, set, skip, whole } of part) {
        if (set) {
          const data = { ...clean(set), ...stamp() }
          // An event deleted for good leaves a marker under its id, which would hide a new one.
          if (whole) batch.set(ref(ctx, 'events', id), data)
          else batch.set(ref(ctx, 'events', id), data, { mergeFields: Object.keys(data) })
        }
        if (skip) {
          const skips = Object.fromEntries(Object.entries(skip).map(([d, on]) => [d, on ? true : deleteField()]))
          batch.set(ref(ctx, 'events', id), { skips, ...stamp() }, { merge: true })
        }
      }
      return batch.commit()
    })
  }
}

export const newEvent = (fields: EventFields): StoredFields => ({ ...fields, skips: {}, seriesId: null, seriesDay: null, deletedAt: null })

/** A deliberate restore is never an Undo's: the marker goes, so Trash shows it the next time. */
export function restoreEvents(ctx: RepoCtx, ids: string[]): void {
  writeEvents(ctx, ids.map((id) => ({ id, set: { deletedAt: null, undoTrashed: false } })))
}

const isDate = (v: unknown): v is DateStr => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && addDays(v, 0) === v
const isTime = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const atLeastOne = (v: unknown, or: number): number => (typeof v === 'number' && Number.isInteger(v) && v >= 1 ? v : or)

/** Null when it has no date to show it on: damaged. It stays stored. */
export function toEvent(snap: QueryDocumentSnapshot): CalEvent | null {
  const d = snap.data({ serverTimestamps: 'none' })
  if (!isDate(d.date)) return null
  const skips: CalEvent['skips'] = {}
  for (const [day, v] of Object.entries((d.skips ?? {}) as Record<string, unknown>)) if (v === true) skips[day] = true
  return {
    id: snap.id,
    title: str(d.title),
    notes: str(d.notes),
    place: str(d.place),
    calendarId: str(d.calendarId),
    color: isColor(d.color) ? d.color : null,
    date: d.date,
    time: isTime(d.time) ? d.time : null,
    minutes: atLeastOne(d.minutes, 60),
    days: atLeastOne(d.days, 1),
    rrule: typeof d.rrule === 'string' ? d.rrule : null,
    reminders: Array.isArray(d.reminders) ? d.reminders.filter((n): n is number => Number.isInteger(n)).slice(0, MAX_REMINDERS) : [],
    skips,
    seriesId: typeof d.seriesId === 'string' ? d.seriesId : null,
    seriesDay: isDate(d.seriesDay) ? d.seriesDay : null,
    updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : 0,
    deletedAt: typeof d.deletedAt === 'number' ? d.deletedAt : null,
    ...(d.undoTrashed === true && typeof d.deletedAt === 'number' ? { undoTrashed: true } : {}),
  }
}

/** Only the fields that are there: the rest comes from the built-in calendar of that id. */
export function toCalendar(snap: QueryDocumentSnapshot): Partial<Calendar> & { id: string } {
  const d = snap.data({ serverTimestamps: 'none' })
  return {
    id: snap.id,
    ...(str(d.name).trim() ? { name: str(d.name) } : {}),
    ...(isColor(d.color) ? { color: d.color } : {}),
    ...(typeof d.order === 'number' ? { order: d.order } : {}),
    ...(typeof d.hidden === 'boolean' ? { hidden: d.hidden } : {}),
    ...(typeof d.removed === 'boolean' ? { removed: d.removed } : {}),
  }
}

export function saveCalendar(ctx: RepoCtx, id: string, patch: Partial<Omit<Calendar, 'id'>>): void {
  const data = { ...patch, ...(patch.name === undefined ? {} : { name: patch.name.trim().slice(0, 100) }) }
  ctx.run(() => setDoc(ref(ctx, 'calendars', id), { ...data, ...stamp() }, { merge: true }))
}

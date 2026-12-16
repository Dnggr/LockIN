import { collection, deleteField, doc, serverTimestamp, setDoc, type QueryDocumentSnapshot } from 'firebase/firestore'
import type { RepoCtx } from '../sync/collectionSync'
import type { DateStr } from '../tasks/dates'
import type { Habit } from './motivationModel'

export type { RepoCtx }

const habitRef = (ctx: RepoCtx, id: string) => doc(ctx.db, 'users', ctx.uid, 'habits', id)
const stamp = () => ({ updatedAt: Date.now(), syncedAt: serverTimestamp() })
const cleanDays = (days: number[]) => [...new Set(days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b)

export function toHabit(snap: QueryDocumentSnapshot): Habit {
  const d = snap.data({ serverTimestamps: 'none' })
  const checkins: Record<DateStr, true> = {}
  if (d.checkins && typeof d.checkins === 'object') {
    for (const [date, v] of Object.entries(d.checkins as Record<string, unknown>)) if (v === true) checkins[date] = true
  }
  return {
    id: snap.id,
    name: typeof d.name === 'string' ? d.name : '',
    days: Array.isArray(d.days) ? cleanDays(d.days.filter((x): x is number => typeof x === 'number')) : [],
    checkins,
    createdAt: typeof d.createdAt === 'number' ? d.createdAt : 0,
    deletedAt: typeof d.deletedAt === 'number' ? d.deletedAt : null,
  }
}

export function createHabit(ctx: RepoCtx, input: { name: string; days: number[] }): string {
  const ref = doc(collection(ctx.db, 'users', ctx.uid, 'habits'))
  const now = Date.now()
  ctx.run(() =>
    setDoc(ref, { name: input.name.trim(), days: cleanDays(input.days), checkins: {}, createdAt: now, deletedAt: null, ...stamp() }),
  )
  return ref.id
}

export function updateHabit(ctx: RepoCtx, id: string, patch: { name?: string; days?: number[] }): void {
  const data: Record<string, unknown> = {}
  if (patch.name !== undefined) data.name = patch.name.trim()
  if (patch.days !== undefined) data.days = cleanDays(patch.days)
  const ref = habitRef(ctx, id)
  ctx.run(() => setDoc(ref, { ...data, ...stamp() }, { merge: true }))
}

/** One map entry per date, so check-ins from two devices both stay. */
export function setCheckin(ctx: RepoCtx, id: string, date: DateStr, checked: boolean): void {
  const ref = habitRef(ctx, id)
  ctx.run(() => setDoc(ref, { checkins: { [date]: checked ? true : deleteField() }, ...stamp() }, { merge: true }))
}

function setDeletedAt(ctx: RepoCtx, id: string, deletedAt: number | null): void {
  const ref = habitRef(ctx, id)
  ctx.run(() => setDoc(ref, { deletedAt, ...stamp() }, { merge: true }))
}
export const trashHabit = (ctx: RepoCtx, id: string): void => setDeletedAt(ctx, id, Date.now())
export const restoreHabit = (ctx: RepoCtx, id: string): void => setDeletedAt(ctx, id, null)

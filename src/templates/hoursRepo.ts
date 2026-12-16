import { collection, doc, serverTimestamp, setDoc, type QueryDocumentSnapshot } from 'firebase/firestore'
import type { RepoCtx } from '../sync/collectionSync'
import type { HoursEntry, HoursLog } from './ojtModel'

export type { RepoCtx }

const logRef = (ctx: RepoCtx, id: string) => doc(ctx.db, 'users', ctx.uid, 'hoursLogs', id)
const entryRef = (ctx: RepoCtx, id: string) => doc(ctx.db, 'users', ctx.uid, 'hoursEntries', id)
const stamp = () => ({ updatedAt: Date.now(), syncedAt: serverTimestamp() })

export function toLog(snap: QueryDocumentSnapshot): HoursLog {
  const d = snap.data({ serverTimestamps: 'none' })
  return {
    id: snap.id,
    name: typeof d.name === 'string' ? d.name : '',
    targetHours: typeof d.targetHours === 'number' && d.targetHours > 0 ? d.targetHours : 1,
    createdAt: typeof d.createdAt === 'number' ? d.createdAt : 0,
    deletedAt: typeof d.deletedAt === 'number' ? d.deletedAt : null,
  }
}

export function toEntry(snap: QueryDocumentSnapshot): HoursEntry {
  const d = snap.data({ serverTimestamps: 'none' })
  const time = (v: unknown) => (typeof v === 'string' && /^\d\d:\d\d$/.test(v) ? v : '00:00')
  return {
    id: snap.id,
    logId: typeof d.logId === 'string' ? d.logId : '',
    date: typeof d.date === 'string' ? d.date : '',
    timeIn: time(d.timeIn),
    timeOut: time(d.timeOut),
    breakMin: typeof d.breakMin === 'number' && Number.isInteger(d.breakMin) && d.breakMin >= 0 && d.breakMin <= 600 ? d.breakMin : 0,
    work: typeof d.work === 'string' ? d.work : '',
    createdAt: typeof d.createdAt === 'number' ? d.createdAt : 0,
    deletedAt: typeof d.deletedAt === 'number' ? d.deletedAt : null,
  }
}

export function createLog(ctx: RepoCtx, input: { name: string; targetHours: number }): string {
  const ref = doc(collection(ctx.db, 'users', ctx.uid, 'hoursLogs'))
  const now = Date.now()
  ctx.run(() => setDoc(ref, { name: input.name.trim().slice(0, 100) || 'OJT', targetHours: input.targetHours, createdAt: now, deletedAt: null, ...stamp() }))
  return ref.id
}

export function updateLog(ctx: RepoCtx, id: string, patch: { name?: string; targetHours?: number }): void {
  const data: Record<string, unknown> = {}
  if (patch.name !== undefined) data.name = patch.name.trim().slice(0, 100) || 'OJT'
  if (patch.targetHours !== undefined) data.targetHours = patch.targetHours
  const ref = logRef(ctx, id)
  ctx.run(() => setDoc(ref, { ...data, ...stamp() }, { merge: true }))
}

export function trashLog(ctx: RepoCtx, id: string): void {
  const ref = logRef(ctx, id)
  ctx.run(() => setDoc(ref, { deletedAt: Date.now(), ...stamp() }, { merge: true }))
}

export function addEntry(ctx: RepoCtx, input: Omit<HoursEntry, 'id' | 'createdAt' | 'deletedAt'>): string {
  const ref = doc(collection(ctx.db, 'users', ctx.uid, 'hoursEntries'))
  const now = Date.now()
  ctx.run(() =>
    setDoc(ref, {
      logId: input.logId, date: input.date, timeIn: input.timeIn, timeOut: input.timeOut, breakMin: input.breakMin,
      work: input.work.trim().slice(0, 2000), createdAt: now, deletedAt: null, ...stamp(),
    }),
  )
  return ref.id
}

export function updateEntry(ctx: RepoCtx, id: string, patch: Partial<Omit<HoursEntry, 'id' | 'logId' | 'createdAt' | 'deletedAt'>>): void {
  const data: Record<string, unknown> = {}
  if (patch.date !== undefined) data.date = patch.date
  if (patch.timeIn !== undefined) data.timeIn = patch.timeIn
  if (patch.timeOut !== undefined) data.timeOut = patch.timeOut
  if (patch.breakMin !== undefined) data.breakMin = patch.breakMin
  if (patch.work !== undefined) data.work = patch.work.trim().slice(0, 2000)
  const ref = entryRef(ctx, id)
  ctx.run(() => setDoc(ref, { ...data, ...stamp() }, { merge: true }))
}

export function trashEntry(ctx: RepoCtx, id: string): void {
  const ref = entryRef(ctx, id)
  ctx.run(() => setDoc(ref, { deletedAt: Date.now(), ...stamp() }, { merge: true }))
}

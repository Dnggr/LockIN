import {
  collection,
  deleteField,
  doc,
  serverTimestamp,
  setDoc,
  Timestamp,
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore'
import { listenLocal, type RepoCtx } from '../sync/collectionSync'
import { todayStr } from './dates'
import { nextOccurrence, TITLE_MAX, type MonthDay, type MonthDays, type Subtask, type Subtasks, type Task } from './taskModel'
import { toRepeat } from './repeat'

export type { RepoCtx }

/** The writable Task fields. */
export type TaskInput = Omit<Task, 'id' | 'syncedAt' | 'updatedAt'>

const tasksCol = (ctx: RepoCtx) => collection(ctx.db, 'users', ctx.uid, 'tasks')
const taskRef = (ctx: RepoCtx, id: string) => doc(ctx.db, 'users', ctx.uid, 'tasks', id)

/** Fields every task write carries. syncedAt is server time: the delta cursor depends on it. */
const stamp = (now = Date.now()) => ({ updatedAt: now, syncedAt: serverTimestamp() })

export function createTask(ctx: RepoCtx, input: Partial<TaskInput> & { title: string }): string {
  const ref = doc(tasksCol(ctx))
  const data = {
    notes: '',
    priority: 0,
    deadline: null,
    targetDate: null,
    estimateMin: null,
    limitMin: null,
    actualMin: null,
    status: 'open',
    reminderAt: null,
    repeat: 'none',
    pageId: null,
    seriesId: null,
    completedAt: null,
    deletedAt: null,
    ...definedOnly(input),
    title: input.title.slice(0, TITLE_MAX),
    ...stamp(),
  }
  ctx.run(() => setDoc(ref, data))
  return ref.id
}

function definedOnly(patch: object): DocumentData {
  const fields: DocumentData = {}
  for (const [k, v] of Object.entries(patch)) if (v !== undefined) fields[k] = v
  return fields
}

export function updateTask(ctx: RepoCtx, id: string, patch: Partial<TaskInput>): void {
  // Only the fields given: a retried op must not touch fields it was not asked to write.
  const fields = definedOnly(patch)
  if (typeof fields.title === 'string') fields.title = fields.title.slice(0, TITLE_MAX)
  const ref = taskRef(ctx, id)
  const data = { ...fields, ...stamp() }
  ctx.run(() => setDoc(ref, data, { merge: true }))
}

/** Writes only these fields of one subtask, so changes to the others on another device stay. Null removes it. */
export function patchSubtask(ctx: RepoCtx, taskId: string, id: string, patch: Partial<Subtask> | null): void {
  const ref = taskRef(ctx, taskId)
  const data = { subtasks: { [id]: patch ?? deleteField() }, ...stamp() }
  ctx.run(() => setDoc(ref, data, { merge: true }))
}

/**
 * existingIds: every task id the store holds, trashed included. A next occurrence whose id is in it is not
 * written again, so tick, untick, tick never resets a next task the user already changed.
 */
export function setTaskDone(ctx: RepoCtx, task: Task, done: boolean, existingIds: ReadonlySet<string>): void {
  const now = Date.now()
  const ref = taskRef(ctx, task.id)
  if (!done) {
    const data = { status: 'open', completedAt: null, ...stamp(now) }
    ctx.run(() => setDoc(ref, data, { merge: true }))
    return
  }
  const next = nextOccurrence(task, todayStr())
  const nextData = next && !existingIds.has(next.id) ? { ...next.data, ...stamp(now) } : null
  const nextRef = next && nextData ? taskRef(ctx, next.id) : null
  const doneData = { status: 'done', completedAt: now, ...stamp(now) }
  // The batch is built inside the op: a committed batch cannot be committed again on Retry.
  ctx.run(() => {
    const batch = writeBatch(ctx.db)
    batch.set(ref, doneData, { merge: true })
    if (nextRef && nextData) batch.set(nextRef, nextData)
    return batch.commit()
  })
}

function setDeletedAt(ctx: RepoCtx, id: string, deletedAt: number | null): void {
  const ref = taskRef(ctx, id)
  // A deliberate trash or restore is never an Undo's: drop the marker so it can't hide or revive this task later.
  const data = { deletedAt, undoTrashed: false, ...stamp() }
  ctx.run(() => setDoc(ref, data, { merge: true }))
}

export const trashTask = (ctx: RepoCtx, id: string): void => setDeletedAt(ctx, id, Date.now())
/** Undo of a tick on a repeating task: trashes the next occurrence it made, marked so Trash hides it and a later tick can make it again. */
export function trashUndoneNext(ctx: RepoCtx, id: string): void {
  const ref = taskRef(ctx, id)
  const data = { deletedAt: Date.now(), undoTrashed: true, ...stamp() }
  ctx.run(() => setDoc(ref, data, { merge: true }))
}
export const restoreTask = (ctx: RepoCtx, id: string): void => setDeletedAt(ctx, id, null)

const PRIORITIES = [0, 1, 2, 3] as const
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

function monthDay(v: unknown): MonthDay | null {
  const { day, on } = (v ?? {}) as Record<string, unknown>
  return typeof day === 'number' && Number.isInteger(day) && day >= 1 && day <= 31 && typeof on === 'string' ? { day, on } : null
}

function toMonthDays(v: unknown): MonthDays | null {
  const { deadline, targetDate } = (v ?? {}) as Record<string, unknown>
  const d = monthDay(deadline)
  const t = monthDay(targetDate)
  return d || t ? { ...(d ? { deadline: d } : {}), ...(t ? { targetDate: t } : {}) } : null
}

function toSubtasks(v: unknown): Subtasks | null {
  const out: Subtasks = {}
  for (const [id, s] of Object.entries((v ?? {}) as Record<string, Record<string, unknown> | null>)) {
    // No title: removed on one device while it was ticked on another. It stays removed.
    if (typeof s?.title === 'string') out[id] = { title: s.title, done: s.done === true, order: num(s.order) ?? 0 }
  }
  return Object.keys(out).length > 0 ? out : null
}

export function toTask(snap: QueryDocumentSnapshot): Task {
  const d = snap.data({ serverTimestamps: 'none' })
  const monthDays = toMonthDays(d.monthDays)
  const subtasks = toSubtasks(d.subtasks)
  return {
    id: snap.id,
    title: typeof d.title === 'string' ? d.title : '',
    notes: typeof d.notes === 'string' ? d.notes : '',
    priority: PRIORITIES.find((p) => p === d.priority) ?? 0,
    deadline: str(d.deadline),
    targetDate: str(d.targetDate),
    estimateMin: num(d.estimateMin),
    limitMin: num(d.limitMin),
    actualMin: num(d.actualMin),
    status: d.status === 'done' ? 'done' : 'open',
    reminderAt: num(d.reminderAt),
    repeat: toRepeat(d.repeat),
    pageId: str(d.pageId),
    seriesId: str(d.seriesId),
    completedAt: num(d.completedAt),
    updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : 0,
    syncedAt: d.syncedAt instanceof Timestamp ? d.syncedAt : null,
    deletedAt: num(d.deletedAt),
    // The marker only means something on a trashed doc.
    ...(d.undoTrashed === true && num(d.deletedAt) !== null ? { undoTrashed: true } : {}),
    ...(typeof d.startTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(d.startTime) ? { startTime: d.startTime } : {}),
    ...(monthDays ? { monthDays } : {}),
    ...(subtasks ? { subtasks } : {}),
  }
}

/** All tasks from the on-device cache only, deleted ones included. */
export function listenLocalTasks(
  ctx: RepoCtx,
  cb: (tasks: Task[], hasPendingWrites: boolean) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  return listenLocal(ctx, 'tasks', toTask, cb, onError)
}

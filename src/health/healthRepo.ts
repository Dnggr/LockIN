import {
  deleteField,
  doc,
  increment,
  serverTimestamp,
  setDoc,
  type QueryDocumentSnapshot,
} from 'firebase/firestore'
import type { RepoCtx } from '../sync/collectionSync'
import type { DateStr } from '../tasks/dates'
import { emptyDay, type ExerciseEntry, type HealthDay, type Mood } from './healthModel'

export type { RepoCtx }

export const MOOD_NOTE_MAX = 500

const healthRef = (ctx: RepoCtx, date: DateStr) => doc(ctx.db, 'users', ctx.uid, 'health', date)

/** Fields every health write carries. syncedAt is server time: the delta cursor depends on it. */
const stamp = () => ({ updatedAt: Date.now(), syncedAt: serverTimestamp() })

// Every write merges, so the first write of a day creates the doc. Health docs are never trashed,
// so deletedAt: null on every write is harmless.
function write(ctx: RepoCtx, date: DateStr, fields: Record<string, unknown>): void {
  const ref = healthRef(ctx, date)
  ctx.run(() => setDoc(ref, { date, deletedAt: null, ...fields, ...stamp() }, { merge: true }))
}

const MOODS: Mood[] = [1, 2, 3, 4, 5]
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)

export function toHealthDay(snap: QueryDocumentSnapshot): HealthDay {
  const d = snap.data({ serverTimestamps: 'none' })
  const exercise: ExerciseEntry[] = []
  if (d.exercise && typeof d.exercise === 'object') {
    for (const [id, e] of Object.entries(d.exercise as Record<string, Record<string, unknown>>)) {
      if (e && typeof e.type === 'string' && typeof e.minutes === 'number') {
        exercise.push({ id, type: e.type, minutes: e.minutes, at: typeof e.at === 'number' ? e.at : 0 })
      }
    }
  }
  exercise.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))
  return {
    ...emptyDay(typeof d.date === 'string' ? d.date : snap.id),
    water: typeof d.water === 'number' ? d.water : 0,
    sleepStart: str(d.sleepStart),
    sleepEnd: str(d.sleepEnd),
    exercise,
    mood: MOODS.find((m) => m === d.mood) ?? null,
    moodNote: typeof d.moodNote === 'string' ? d.moodNote : '',
    updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : 0,
  }
}

/** Water changes only by increment, so two devices adding offline both count. */
export function addWater(ctx: RepoCtx, date: DateStr, delta: 1 | -1): void {
  write(ctx, date, { water: increment(delta) })
}

export function setSleep(ctx: RepoCtx, date: DateStr, sleepStart: string | null, sleepEnd: string | null): void {
  write(ctx, date, { sleepStart, sleepEnd })
}

export function addExercise(ctx: RepoCtx, date: DateStr, type: string, minutes: number): string {
  const id = crypto.randomUUID()
  write(ctx, date, { exercise: { [id]: { type, minutes, at: Date.now() } } })
  return id
}

export function removeExercise(ctx: RepoCtx, date: DateStr, entryId: string): void {
  write(ctx, date, { exercise: { [entryId]: deleteField() } })
}

/** The note is only written when given, so clearing the mood keeps what was typed. */
export function setMood(ctx: RepoCtx, date: DateStr, mood: Mood | null, moodNote?: string): void {
  write(ctx, date, {
    mood,
    ...(moodNote === undefined ? {} : { moodNote: moodNote.slice(0, MOOD_NOTE_MAX) }),
  })
}

import { collection, doc, increment, serverTimestamp, setDoc, type QueryDocumentSnapshot } from 'firebase/firestore'
import type { RepoCtx } from '../sync/collectionSync'
import type { Goal } from './motivationModel'

export type { RepoCtx }

const goalRef = (ctx: RepoCtx, id: string) => doc(ctx.db, 'users', ctx.uid, 'goals', id)
const stamp = () => ({ updatedAt: Date.now(), syncedAt: serverTimestamp() })

export function toGoal(snap: QueryDocumentSnapshot): Goal {
  const d = snap.data({ serverTimestamps: 'none' })
  return {
    id: snap.id,
    name: typeof d.name === 'string' ? d.name : '',
    target: typeof d.target === 'number' && d.target > 0 ? d.target : 1,
    current: typeof d.current === 'number' ? d.current : 0,
    unit: typeof d.unit === 'string' ? d.unit : '',
    createdAt: typeof d.createdAt === 'number' ? d.createdAt : 0,
    deletedAt: typeof d.deletedAt === 'number' ? d.deletedAt : null,
  }
}

export function createGoal(ctx: RepoCtx, input: { name: string; target: number; unit: string }): string {
  const ref = doc(collection(ctx.db, 'users', ctx.uid, 'goals'))
  const now = Date.now()
  ctx.run(() =>
    setDoc(ref, { name: input.name.trim(), target: input.target, current: 0, unit: input.unit.trim(), createdAt: now, deletedAt: null, ...stamp() }),
  )
  return ref.id
}

/** `current` here overwrites (last write wins). Use addToGoal for adding. */
export function updateGoal(ctx: RepoCtx, id: string, patch: { name?: string; target?: number; unit?: string; current?: number }): void {
  const data: Record<string, unknown> = {}
  if (patch.name !== undefined) data.name = patch.name.trim()
  if (patch.unit !== undefined) data.unit = patch.unit.trim()
  if (patch.target !== undefined) data.target = patch.target
  if (patch.current !== undefined) data.current = patch.current
  const ref = goalRef(ctx, id)
  ctx.run(() => setDoc(ref, { ...data, ...stamp() }, { merge: true }))
}

/** Progress changes by increment, so two devices adding offline both count. */
export function addToGoal(ctx: RepoCtx, id: string, amount: number): void {
  const ref = goalRef(ctx, id)
  ctx.run(() => setDoc(ref, { current: increment(amount), ...stamp() }, { merge: true }))
}

function setDeletedAt(ctx: RepoCtx, id: string, deletedAt: number | null): void {
  const ref = goalRef(ctx, id)
  ctx.run(() => setDoc(ref, { deletedAt, ...stamp() }, { merge: true }))
}
export const trashGoal = (ctx: RepoCtx, id: string): void => setDeletedAt(ctx, id, Date.now())
export const restoreGoal = (ctx: RepoCtx, id: string): void => setDeletedAt(ctx, id, null)

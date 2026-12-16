import { collection, doc, increment, serverTimestamp, writeBatch } from 'firebase/firestore'
import type { RepoCtx } from '../sync/collectionSync'

/**
 * Writes one finished focus session and adds its minutes to the task's actualMin with increment(),
 * so two devices' sessions add up. Sessions under 1 minute are not written.
 */
export function recordSession(
  ctx: RepoCtx,
  s: { taskId: string | null; startedAt: number; endedAt: number; minutes: number },
): void {
  if (!(s.minutes >= 1)) return
  const now = Date.now()
  const sessionRef = doc(collection(ctx.db, 'users', ctx.uid, 'focusSessions'))
  const taskRef = s.taskId ? doc(ctx.db, 'users', ctx.uid, 'tasks', s.taskId) : null
  const session = {
    taskId: s.taskId,
    startedAt: s.startedAt,
    endedAt: s.endedAt,
    minutes: s.minutes,
    updatedAt: now,
    syncedAt: serverTimestamp(),
    deletedAt: null,
  }
  // The batch is built inside the op: a committed batch cannot be committed again on Retry.
  ctx.run(() => {
    const batch = writeBatch(ctx.db)
    batch.set(sessionRef, session)
    if (taskRef) batch.update(taskRef, { actualMin: increment(s.minutes), updatedAt: now, syncedAt: serverTimestamp() })
    return batch.commit()
  })
}

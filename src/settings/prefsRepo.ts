import { doc, onSnapshot, serverTimestamp, setDoc, type DocumentData, type Unsubscribe } from 'firebase/firestore'
import type { RepoCtx } from '../sync/collectionSync'

export interface Prefs { parkinsonPct: 50 | 75 | 100; weekStart: 0 | 1; waterGoal: number
  /** `blank`, `builtin:<name>` or an own template id. */
  journalTemplate: string
}

export const DEFAULT_PREFS: Prefs = { parkinsonPct: 75, weekStart: 1, waterGoal: 8, journalTemplate: 'blank' }

const prefsRef = (ctx: RepoCtx) => doc(ctx.db, 'users', ctx.uid, 'settings', 'prefs')

export function coerce(d: DocumentData): Prefs {
  return {
    parkinsonPct: d.parkinsonPct === 50 || d.parkinsonPct === 100 ? d.parkinsonPct : DEFAULT_PREFS.parkinsonPct,
    weekStart: d.weekStart === 0 ? 0 : DEFAULT_PREFS.weekStart,
    waterGoal: Number.isInteger(d.waterGoal) && d.waterGoal >= 1 && d.waterGoal <= 30 ? d.waterGoal : DEFAULT_PREFS.waterGoal,
    journalTemplate: typeof d.journalTemplate === 'string' && d.journalTemplate ? d.journalTemplate : DEFAULT_PREFS.journalTemplate,
  }
}

/** Calls cb with the coerced prefs, or null while no doc exists. Works from the cache offline. */
export function listenPrefs(
  ctx: RepoCtx,
  cb: (prefs: Prefs | null) => void,
  onError: (err: Error) => void = (err) => console.error('listenPrefs failed', err),
): Unsubscribe {
  return onSnapshot(prefsRef(ctx), { includeMetadataChanges: false }, (snap) => cb(snap.exists() ? coerce(snap.data()) : null), onError)
}

export function setPrefsDoc(ctx: RepoCtx, patch: Partial<Prefs>): void {
  const ref = prefsRef(ctx)
  const data = { ...patch, updatedAt: Date.now(), syncedAt: serverTimestamp() }
  ctx.run(() => setDoc(ref, data, { merge: true }))
}

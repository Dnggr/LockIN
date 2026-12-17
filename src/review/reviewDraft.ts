import type { ReviewAnswers } from './reviewNote'

export const REVIEW_DRAFT_PREFIX = 'lockin.review.draft.'
const key = (uid: string, weekStart: string) => `${REVIEW_DRAFT_PREFIX}${uid}.${weekStart}`

/** Unsaved answers for one week on this device, or null. */
export function loadDraft(uid: string | null, weekStart: string): ReviewAnswers | null {
  if (!uid) return null
  try {
    const raw = localStorage.getItem(key(uid, weekStart))
    if (!raw) return null
    const d = JSON.parse(raw) as Partial<ReviewAnswers>
    return { well: String(d.well ?? ''), notWell: String(d.notWell ?? ''), focus: String(d.focus ?? '') }
  } catch {
    return null
  }
}

/** Keeps typed answers; all three empty removes the draft. Storage that is full or blocked is ignored. */
export function saveDraft(uid: string | null, weekStart: string, a: ReviewAnswers): void {
  if (!uid) return
  try {
    if (!a.well && !a.notWell && !a.focus) localStorage.removeItem(key(uid, weekStart))
    else localStorage.setItem(key(uid, weekStart), JSON.stringify(a))
  } catch { /* the draft is a convenience */ }
}

export function clearDraft(uid: string | null, weekStart: string): void {
  if (!uid) return
  try { localStorage.removeItem(key(uid, weekStart)) } catch { /* ignore */ }
}

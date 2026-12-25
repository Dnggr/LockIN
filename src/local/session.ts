import { terminate } from 'firebase/firestore'
import { db } from '../firebase/app'
import { LOCAL_UID, MODE_KEY, type Mode } from '../firebase/mode'
import { PENDING_NOTES_PREFIX } from '../notes/pendingNotes'
import { AUTO_OPEN_KEY } from '../review/autoOpenKey'
import { REVIEW_DRAFT_PREFIX } from '../review/reviewDraft'
import { flushAll, waitForLocalCommit } from '../sync/flushRegistry'
import { LAST_EXPORT_KEY, NEXT_NUDGE_KEY } from './keys'
import { deleteLocalDbs, LOCAL_DB_KEY } from './localDb'
import { WRITES_KEY } from './writeCount'


/** A running timer points at a task of the data being left. */
function forgetSession(): void {
  localStorage.removeItem('lockin.timer')
  localStorage.removeItem(AUTO_OPEN_KEY)
}

/** Switches between an account and this device only. Nothing is deleted: the other side is there on return. */
export async function switchMode(mode: Mode, reload: () => void = () => location.reload()): Promise<void> {
  flushAll()
  await waitForLocalCommit(db)
  forgetSession()
  localStorage.setItem(MODE_KEY, mode)
  reload()
}

/** Drops the local databases and everything on the device that belongs to them. */
export async function forgetLocalData(): Promise<void> {
  await deleteLocalDbs(null)
  localStorage.removeItem(`${PENDING_NOTES_PREFIX}${LOCAL_UID}`)
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(`${REVIEW_DRAFT_PREFIX}${LOCAL_UID}.`)) localStorage.removeItem(key)
  }
  localStorage.removeItem(LOCAL_DB_KEY)
  localStorage.removeItem(WRITES_KEY)
  localStorage.removeItem(LAST_EXPORT_KEY)
  localStorage.removeItem(NEXT_NUDGE_KEY)
  // The desktop app's daily copies hold the same data.
  await window.lockin?.deleteBackups?.()
}

/** Without an account: deletes all data and goes back to the first screen. */
export async function eraseLocal(reload: () => void = () => location.reload()): Promise<void> {
  await terminate(db)
  await forgetLocalData()
  forgetSession()
  localStorage.removeItem(MODE_KEY)
  reload()
}

import { useState } from 'react'
import { Link } from 'react-router'
import { isLocalMode } from '../firebase/mode'
import { usePagesStore } from '../notes/pagesStore'
import { LAST_EXPORT_KEY, NEXT_NUDGE_KEY } from './keys'

const DAY = 86_400_000
/** A few notes: before that there is little to lose. */
const MIN_NOTES = 3

/** Whether to remind now. The first time there is something to lose, it only starts a week's wait. */
export function backupDue(notes: number, now = Date.now()): boolean {
  if (!isLocalMode() || notes < MIN_NOTES) return false
  const next = Number(localStorage.getItem(NEXT_NUDGE_KEY))
  if (!next) {
    localStorage.setItem(NEXT_NUDGE_KEY, String(now + 7 * DAY))
    return false
  }
  return now >= Math.max(next, (Number(localStorage.getItem(LAST_EXPORT_KEY)) || 0) + 30 * DAY)
}

/** Without an account: a monthly line on Today that this device has the only copy. */
export function BackupNotice() {
  const notes = usePagesStore((s) => s.pages.filter((p) => p.deletedAt === null).length)
  const [closed, setClosed] = useState(false)
  if (closed || !backupDue(notes)) return null
  const later = () => {
    localStorage.setItem(NEXT_NUDGE_KEY, String(Date.now() + 30 * DAY))
    setClosed(true)
  }
  return (
    <section aria-label="Backup" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded border border-neutral-300 px-4 py-3 text-sm dark:border-neutral-700">
      <p className="min-w-0 flex-1 basis-60">Your notes are only on this device. Export a copy and keep it somewhere else.</p>
      <Link to="/settings" className="font-medium text-blue-700 hover:underline dark:text-blue-300">Open Settings</Link>
      <button type="button" onClick={later} className="text-neutral-500 hover:underline">Not now</button>
    </section>
  )
}

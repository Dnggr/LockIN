import { useEffect, useRef } from 'react'
import { db } from '../firebase/app'
import { isLocalMode } from '../firebase/mode'
import { usePagesStore } from '../notes/pagesStore'
import { isOnline } from '../sync/index'
import { useTasksStore } from '../tasks/tasksStore'

export const PURGE_DELAY_MS = 10_000

/** Once per app start, 10 s after the pages and tasks stores load, and only when online. Failures are ignored; the next start retries. */
export function usePurgeOnStart(uid: string): void {
  const pagesLoaded = usePagesStore((s) => s.loaded)
  const tasksLoaded = useTasksStore((s) => s.loaded)
  const ready = pagesLoaded && tasksLoaded
  const done = useRef(false)
  useEffect(() => {
    if (!ready || done.current) return
    const timer = setTimeout(() => {
      done.current = true
      if (!isOnline() && !isLocalMode()) return
      // Writes are awaited here (network-only), so the sync tracker is bypassed on purpose.
      // Loaded only now: the app starts without it.
      import('./purgeRepo').then((m) => m.purgeExpired({ db, uid, run: (op) => void op() }, Date.now())).catch(() => {})
    }, PURGE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [uid, ready])
}

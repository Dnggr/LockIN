import { useEffect } from 'react'
import { db } from '../firebase/app'
import { isOnline } from '../sync/index'
import { purgeExpired } from './purgeRepo'

export const PURGE_DELAY_MS = 10_000

/** Once per app start, 10 s after the stores load, and only when online. Failures are ignored; the next start retries. */
export function usePurgeOnStart(uid: string): void {
  useEffect(() => {
    const timer = setTimeout(() => {
      if (!isOnline()) return
      // Writes are awaited here (network-only), so the sync tracker is bypassed on purpose.
      purgeExpired({ db, uid, run: (op) => void op() }, Date.now()).catch(() => {})
    }, PURGE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [uid])
}

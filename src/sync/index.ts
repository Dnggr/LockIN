import { waitForPendingWrites } from 'firebase/firestore'
import { db } from '../firebase/app'
import { createSyncTracker } from './syncTracker'

export const syncTracker = createSyncTracker({
  waitForPendingWrites: () => waitForPendingWrites(db),
  isOnline: () => navigator.onLine,
  onOnlineChange: (cb) => {
    window.addEventListener('online', cb)
    window.addEventListener('offline', cb)
    return () => {
      window.removeEventListener('online', cb)
      window.removeEventListener('offline', cb)
    }
  },
})

export { flushAll, registerFlush, waitForLocalCommit } from './flushRegistry'

import { disableNetwork, enableNetwork, waitForPendingWrites } from 'firebase/firestore'
import { db } from '../firebase/app'
import { isLocalMode } from '../firebase/mode'
import { countLocalWrite } from '../local/writeCount'
import { flushAll, waitForLocalCommit } from './flushRegistry'
import { createSyncTracker } from './syncTracker'

const E2E_OFFLINE_KEY = 'lockin.e2e.offline'

/**
 * In `--mode e2e` the tests simulate offline by blocking the emulator hosts, which the browser
 * does not report through navigator.onLine; they set this flag instead. Production builds
 * replace MODE with a constant and drop the branch.
 */
export function isOnline(): boolean {
  // Without an account nothing is ever waited for from a server: every screen may trust what is on the device.
  if (isLocalMode()) return false
  if (import.meta.env.MODE === 'e2e' && localStorage.getItem(E2E_OFFLINE_KEY) === '1') return false
  return navigator.onLine
}

export const syncTracker = createSyncTracker({
  waitForPendingWrites: () => waitForPendingWrites(db),
  isOnline,
  onLocalWrite: isLocalMode() ? countLocalWrite : undefined,
  onOnlineChange: (cb) => {
    window.addEventListener('online', cb)
    window.addEventListener('offline', cb)
    return () => {
      window.removeEventListener('online', cb)
      window.removeEventListener('offline', cb)
    }
  },
})

export interface LockinTestHooks {
  /** Flush pending autosaves, then wait until every queued write is in IndexedDB. */
  commitLocal(): Promise<void>
  /** Stop Firestore's network (an open channel survives a request block). */
  disableNetwork(): Promise<void>
  /** Turn Firestore's network back on after disableNetwork. */
  enableNetwork(): Promise<void>
}

declare global {
  interface Window {
    __lockinTest?: LockinTestHooks
  }
}

if (import.meta.env.MODE === 'e2e') {
  window.__lockinTest = {
    commitLocal: async () => {
      flushAll()
      await waitForLocalCommit(db)
    },
    disableNetwork: () => disableNetwork(db),
    enableNetwork: () => enableNetwork(db),
  }
}

export { flushAll, registerFlush, waitForLocalCommit } from './flushRegistry'

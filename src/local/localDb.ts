import { initializeApp, type FirebaseApp } from 'firebase/app'
import {
  CACHE_SIZE_UNLIMITED,
  disableNetwork,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  persistentSingleTabManager,
  type Firestore,
} from 'firebase/firestore'
import { getPlatform } from '../platform'
import { localWrites } from './writeCount'

/** Which local database is the current one (see compactLocal). */
export const LOCAL_DB_KEY = 'lockin.localDb'
const FIRST_DB = 'lockin-local'

export const currentLocalDb = (): string => localStorage.getItem(LOCAL_DB_KEY) ?? FIRST_DB
/** Something was written on this device without an account, and it is still here. */
export const hasLocalData = (): boolean => localStorage.getItem(LOCAL_DB_KEY) !== null && localWrites() > 0

/** The project does not exist: the network is off from the start, so nothing is ever sent. */
export function openLocalDb(name: string): { app: FirebaseApp; db: Firestore } {
  // The app name is part of the IndexedDB name, so this data never mixes with an account's cache.
  const app = initializeApp({ apiKey: 'local', projectId: name, appId: 'local' }, name)
  const db = initializeFirestore(app, {
    localCache: persistentLocalCache({
      // There is no server copy to fall back on: a second browser tab must share the database, not get an
      // empty one in memory. The desktop and Android apps have one window, see firebase/app.ts.
      tabManager: getPlatform() === 'web' ? persistentMultipleTabManager() : persistentSingleTabManager({ forceOwnership: true }),
      cacheSizeBytes: CACHE_SIZE_UNLIMITED,
    }),
  })
  void disableNetwork(db)
  return { app, db }
}

/** Firestore names its database firestore/<app name>/<project>/main. */
const localNameOf = (idb: string): string | null => {
  const [root, app] = idb.split('/')
  return root === 'firestore' && app?.startsWith(FIRST_DB) ? app : null
}

function deleteDb(name: string): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(name)
    req.onsuccess = req.onerror = req.onblocked = () => resolve()
  })
}

/** Deletes local databases from this device, except the one named in `keep`. */
export async function deleteLocalDbs(keep: string | null): Promise<void> {
  const all = await indexedDB.databases()
  await Promise.all(
    all
      .map((d) => d.name ?? '')
      .filter((n) => localNameOf(n) !== null && localNameOf(n) !== keep)
      .map(deleteDb),
  )
}

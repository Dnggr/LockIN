import { initializeApp } from 'firebase/app'
import { connectAuthEmulator, indexedDBLocalPersistence, initializeAuth } from 'firebase/auth'
import {
  CACHE_SIZE_UNLIMITED,
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentSingleTabManager,
  type Firestore,
} from 'firebase/firestore'
import { currentLocalDb, LOCAL_DB_KEY, openLocalDb } from '../local/localDb'
import { getPlatform } from '../platform'
import { cloudConfig, keepBuiltInConfig, ownConfig } from './config'
import { isLocalMode } from './mode'

/** With no project there is nothing to log in to: the login screen offers no form, so these are never used. */
const NO_PROJECT = { apiKey: 'none', projectId: 'lockin-not-configured', appId: 'none' }

export const firebaseApp = initializeApp(cloudConfig() ?? NO_PROJECT)

// No popup resolver: it breaks in Electron and Capacitor.
export const auth = initializeAuth(firebaseApp, { persistence: indexedDBLocalPersistence })

function openCloudDb(): Firestore {
  return initializeFirestore(firebaseApp, {
    localCache: persistentLocalCache({
      // Without forceOwnership, a relaunch within ~5 s of a hard kill finds the old IndexedDB lease and
      // silently falls back to an empty memory cache. Electron's single-instance lock (Task 11) and
      // Android's single WebView guarantee one owner there; web tabs may be real second owners.
      tabManager: persistentSingleTabManager(getPlatform() === 'web' ? undefined : { forceOwnership: true }),
      cacheSizeBytes: CACHE_SIZE_UNLIMITED,
    }),
  })
}

function openCurrentLocalDb(): Firestore {
  const name = currentLocalDb()
  localStorage.setItem(LOCAL_DB_KEY, name)
  return openLocalDb(name).db
}

export const db: Firestore = isLocalMode() ? openCurrentLocalDb() : openCloudDb()

// Not in Node (the data layer's tests), nor the made-up project of the emulators.
if (import.meta.env.VITE_USE_EMULATOR !== 'true' && typeof localStorage !== 'undefined') keepBuiltInConfig()

if (import.meta.env.VITE_USE_EMULATOR === 'true' && !ownConfig()) {
  if (!isLocalMode()) connectFirestoreEmulator(db, '127.0.0.1', 8080)
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
}

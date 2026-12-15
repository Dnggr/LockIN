import { initializeApp } from 'firebase/app'
import { connectAuthEmulator, indexedDBLocalPersistence, initializeAuth } from 'firebase/auth'
import {
  CACHE_SIZE_UNLIMITED,
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentSingleTabManager,
} from 'firebase/firestore'
import { getPlatform } from '../platform'

export const firebaseApp = initializeApp({
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
})

// No popup resolver: it breaks in Electron and Capacitor.
export const auth = initializeAuth(firebaseApp, { persistence: indexedDBLocalPersistence })

export const db = initializeFirestore(firebaseApp, {
  localCache: persistentLocalCache({
    // Without forceOwnership, a relaunch within ~5 s of a hard kill finds the old IndexedDB lease and
    // silently falls back to an empty memory cache. Electron's single-instance lock (Task 11) and
    // Android's single WebView guarantee one owner there; web tabs may be real second owners.
    tabManager: persistentSingleTabManager(getPlatform() === 'web' ? undefined : { forceOwnership: true }),
    cacheSizeBytes: CACHE_SIZE_UNLIMITED,
  }),
})

if (import.meta.env.VITE_USE_EMULATOR === 'true') {
  connectFirestoreEmulator(db, '127.0.0.1', 8080)
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
}

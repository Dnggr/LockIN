import { App as CapApp } from '@capacitor/app'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { waitForPendingWrites } from 'firebase/firestore'
import { db } from './firebase/app'
import { isLocalMode } from './firebase/mode'
import { tidyLocalDb } from './local/tidy'
import { installAndroidBack } from './layout/androidBack'
import { initTheme } from './layout/theme'
import { initMotion } from './ui/motion'
import { flushAppHidden, installExitFlush } from './notes/autosaver'
import { autosaver } from './notes/autosaverInstance'
import { clearStashed, stashPending } from './notes/pendingNotes'
import { usePagesStore } from './notes/pagesStore'
import { keepAppOffline } from './offlineApp'
import { getPlatform } from './platform'
import { flushAll, waitForLocalCommit } from './sync'
import './index.css'

initTheme()
initMotion()
installExitFlush(
  autosaver,
  (entries) => {
    const { uid, pages } = usePagesStore.getState()
    const typed = entries.flatMap((e) => {
      const base = pages.find((p) => p.id === e.id)?.updatedAt
      return base === undefined ? [] : [{ ...e, base }]
    })
    return { uid, token: stashPending(uid, typed) }
  },
  (ids, s) => clearStashed(s.uid, ids, s.token),
  // The server's acknowledgement, not the local commit: a tab on the memory cache (second tab, fallback) commits in memory only.
  () => (isLocalMode() ? waitForLocalCommit(db) : waitForPendingWrites(db)),
)
// Android's WebView does not reliably fire visibilitychange when the app is backgrounded; pause does.
if (getPlatform() === 'android') void CapApp.addListener('pause', () => flushAppHidden(autosaver))
installAndroidBack()
keepAppOffline()
// Electron holds the window close until pending edits are in the local Firestore queue.
window.lockin?.onBeforeClose(async () => {
  flushAll()
  await waitForLocalCommit(db)
})
// Hidden to the tray or minimized: no visibility change fires on the desktop, so flush here.
window.lockin?.onHidden(() => flushAppHidden(autosaver))

// Before the first render, so nothing can be typed while the local database is rewritten.
if (isLocalMode()) await tidyLocalDb()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

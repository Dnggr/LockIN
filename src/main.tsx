import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { db } from './firebase/app'
import { initTheme } from './layout/theme'
import { initMotion } from './ui/motion'
import { flushAppHidden, installExitFlush } from './notes/autosaver'
import { autosaver } from './notes/autosaverInstance'
import { stashPending } from './notes/pendingNotes'
import { usePagesStore } from './notes/pagesStore'
import { flushAll, waitForLocalCommit } from './sync'
import './index.css'

initTheme()
initMotion()
installExitFlush(autosaver, (entries) => stashPending(usePagesStore.getState().uid, entries))
// Electron holds the window close until pending edits are in the local Firestore queue.
window.lockin?.onBeforeClose(async () => {
  flushAll()
  await waitForLocalCommit(db)
})
// Hidden to the tray or minimized: no visibility change fires on the desktop, so flush here.
window.lockin?.onHidden(() => flushAppHidden(autosaver))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

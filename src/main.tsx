import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { db } from './firebase/app'
import { initTheme } from './layout/theme'
import { installExitFlush } from './notes/autosaver'
import { autosaver } from './notes/autosaverInstance'
import { flushAll, waitForLocalCommit } from './sync'
import './index.css'

initTheme()
installExitFlush(autosaver)
// Electron holds the window close until pending edits are in the local Firestore queue.
window.lockin?.onBeforeClose(async () => {
  flushAll()
  await waitForLocalCommit(db)
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

import { App as CapApp } from '@capacitor/app'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { db } from './firebase/app'
import { initTheme } from './layout/theme'
import { installExitFlush } from './notes/autosaver'
import { autosaver } from './notes/autosaverInstance'
import { getPlatform } from './platform'
import { flushAll, waitForLocalCommit } from './sync'
import './index.css'

initTheme()
installExitFlush(autosaver)
// Android's WebView does not reliably fire visibilitychange when the app is backgrounded; pause does.
if (getPlatform() === 'android') void CapApp.addListener('pause', () => autosaver.appHidden())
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

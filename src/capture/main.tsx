// Entry of the quick-capture window. Deliberately tiny: no Firebase, stores or sync, so this page
// can never compete with the main window for Firestore's cache.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { initTheme } from '../layout/theme'
import { CaptureView } from './CaptureView'
import '../index.css'

initTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CaptureView />
  </StrictMode>,
)

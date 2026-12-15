import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { initTheme } from './layout/theme'
import { installExitFlush } from './notes/autosaver'
import { autosaver } from './notes/autosaverInstance'
import './index.css'

initTheme()
installExitFlush(autosaver)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

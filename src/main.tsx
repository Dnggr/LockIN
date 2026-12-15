import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { installExitFlush } from './notes/autosaver'
import { autosaver } from './notes/autosaverInstance'
import './index.css'

installExitFlush(autosaver)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

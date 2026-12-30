import { HashRouter } from 'react-router'
import { AuthGate } from './auth/AuthGate'
import { AppShell } from './layout/AppShell'
import { TitleBar } from './layout/TitleBar'

export default function App() {
  // No startTransition for route changes: in a transition, store updates keep restarting the
  // render, so the previous note stayed on screen (and took typing) after the URL had changed.
  return (
    <HashRouter useTransitions={false}>
      <TitleBar />
      <AuthGate>
        <AppShell />
      </AuthGate>
    </HashRouter>
  )
}

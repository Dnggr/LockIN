import { useLayoutEffect, useState, type ReactNode } from 'react'
import { usePagesStore } from '../notes/pagesStore'
import { useAuthUser } from './authService'
import { LoginScreen } from './LoginScreen'

export function AuthGate({ children }: { children: ReactNode }) {
  const { user, ready } = useAuthUser()
  if (!ready) return <div className="min-h-screen bg-neutral-950" />
  return user ? (
    <PagesSession key={user.uid} uid={user.uid}>
      {children}
    </PagesSession>
  ) : (
    <LoginScreen />
  )
}

/**
 * Starts the pages store for the signed-in user. Children render only once start() has run,
 * so the sync badge never paints `Synced` before writes queued by an earlier session are known.
 * Until the first cache snapshot the tree is simply empty.
 */
function PagesSession({ uid, children }: { uid: string; children: ReactNode }) {
  const [started, setStarted] = useState(false)
  useLayoutEffect(() => {
    const stop = usePagesStore.getState().start(uid)
    setStarted(true)
    return stop
  }, [uid])
  return started ? <>{children}</> : null
}

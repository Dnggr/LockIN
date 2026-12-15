import type { ReactNode } from 'react'
import { useAuthUser } from './authService'
import { LoginScreen } from './LoginScreen'

export function AuthGate({ children }: { children: ReactNode }) {
  const { user, ready } = useAuthUser()
  if (!ready) return <div className="min-h-screen bg-neutral-950" />
  return user ? <>{children}</> : <LoginScreen />
}

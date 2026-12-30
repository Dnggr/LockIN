import { lazy, Suspense, useState, type FormEvent } from 'react'
import { appConfig, builtInConfig, cloudConfig, ownConfig } from '../firebase/config'
import { switchMode } from '../local/session'
import { getPlatform } from '../platform'
import { peekSignedOutNotice } from './authHealth'
import { friendlyAuthError, resetPassword, signInEmail, signInGoogle, signUpEmail } from './authService'

// Rarely opened, so it stays out of the code that loads at start.
const FirebaseSetup = lazy(() => import('./FirebaseSetup').then((m) => ({ default: m.FirebaseSetup })))

const NO_NET = 'No internet. The first login on this device needs internet.'

function messageOf(err: unknown): string {
  const e = err as { code?: string; message?: string }
  if (e?.code) return friendlyAuthError(e.code)
  return e?.message || friendlyAuthError('')
}

export function LoginScreen() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [notice] = useState(peekSignedOutNotice)
  const [busy, setBusy] = useState(false)
  const [setup, setSetup] = useState(false)
  const [cloud] = useState(() => cloudConfig() !== null)
  const offline = !navigator.onLine

  async function run(fn: () => Promise<void>, success?: string) {
    setError(null)
    setInfo(null)
    setBusy(true)
    try {
      await fn()
      if (success) setInfo(success)
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    void run(() => signInEmail(email, password))
  }

  const input = 'mt-1 w-full rounded border border-neutral-600 bg-neutral-800 px-3 py-2 text-neutral-100'
  const base = 'rounded px-3 py-2 text-neutral-100 disabled:opacity-60'
  const btn = `${base} bg-neutral-700 hover:bg-neutral-600`
  const primary = `${base} bg-blue-600 hover:bg-blue-500`
  const useLocal = () => void run(() => switchMode('local'))

  return (
    <div className="flex min-h-[calc(100dvh-var(--titlebar-h))] items-center justify-center bg-neutral-950 px-4 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <div className="w-full max-w-sm space-y-4 py-6">
        <header className="flex items-center gap-3">
          <img src="favicon.png" alt="" className="h-11 w-11 rounded-lg" />
          <div>
            <h1 className="text-xl font-bold text-neutral-100">LockIN</h1>
            <p className="text-sm text-neutral-400">Notes, tasks and focus, with or without internet.</p>
          </div>
        </header>
        {notice && <p role="status" className="text-amber-400">You were signed out. Log in again to keep syncing.</p>}
        {setup ? (
          <Suspense fallback={null}><FirebaseSetup onClose={() => setSetup(false)} /></Suspense>
        ) : cloud ? (
          <>
            {offline && <p className="text-amber-400">{NO_NET}</p>}
            <form onSubmit={onSubmit} className="space-y-3">
              <label className="block text-sm text-neutral-300">
                Email
                <input type="email" autoComplete="email" className={input} value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              <label className="block text-sm text-neutral-300">
                Password
                <input type="password" autoComplete="current-password" className={input} value={password} onChange={(e) => setPassword(e.target.value)} />
              </label>
              {error && <p role="alert" className="text-red-400">{error}</p>}
              {info && <p role="status" className="text-green-400">{info}</p>}
              <div className="flex gap-2">
                <button type="submit" disabled={busy} className={`${primary} flex-1`}>Log in</button>
                <button type="button" disabled={busy} className={`${btn} flex-1`} onClick={() => void run(() => signUpEmail(email, password))}>
                  Create account
                </button>
              </div>
              <button
                type="button"
                disabled={busy}
                className="text-sm text-neutral-400 underline"
                onClick={() => void run(() => resetPassword(email), 'Password reset email sent.')}
              >
                Forgot password?
              </button>
            </form>
            {/* Google logins are tied to the project the app was built with. The desktop app keeps what they need (googleClient.ts); Android cannot. */}
            {!ownConfig() && ((getPlatform() === 'electron' && appConfig()) || (getPlatform() === 'android' && builtInConfig())) && (
              <button type="button" disabled={busy} className={`${btn} w-full`} onClick={() => void run(signInGoogle)}>
                Continue with Google
              </button>
            )}
            <div className="space-y-2 border-t border-neutral-800 pt-4">
              <button type="button" disabled={busy} className={`${btn} w-full`} onClick={useLocal}>Use without an account</button>
              <p className="text-sm text-neutral-400">Everything stays on this device. You can add an account later.</p>
              <button type="button" className="text-sm text-neutral-400 underline" onClick={() => setSetup(true)}>Use your own Firebase project</button>
            </div>
          </>
        ) : (
          <div className="space-y-3">
            <button type="button" disabled={busy} className={`${primary} w-full`} onClick={useLocal}>Start</button>
            <p className="text-sm text-neutral-400">No account needed. Everything stays on this device, and you can add sync later.</p>
            <button type="button" className={`${btn} w-full`} onClick={() => setSetup(true)}>Set up sync between devices</button>
            {error && <p role="alert" className="text-red-400">{error}</p>}
          </div>
        )}
      </div>
    </div>
  )
}

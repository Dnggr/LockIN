import { useState, type FormEvent } from 'react'
import { getPlatform } from '../platform'
import { peekSignedOutNotice } from './authHealth'
import { friendlyAuthError, resetPassword, signInEmail, signInGoogle, signUpEmail } from './authService'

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

  const input = 'w-full rounded border border-neutral-600 bg-neutral-800 px-3 py-2 text-neutral-100'
  const btn = 'rounded bg-neutral-700 px-3 py-2 text-neutral-100 hover:bg-neutral-600'

  return (
    <div className="flex min-h-screen items-center justify-center bg-neutral-950 p-4">
      <div className="w-full max-w-sm space-y-3">
        {notice && <p role="status" className="text-amber-400">You were signed out. Log in again to keep syncing.</p>}
        {offline && <p className="text-amber-400">{NO_NET}</p>}
        <form onSubmit={onSubmit} className="space-y-3">
          <label className="block text-sm text-neutral-300">
            Email
            <input type="email" className={input} value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="block text-sm text-neutral-300">
            Password
            <input type="password" className={input} value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          {error && <p role="alert" className="text-red-400">{error}</p>}
          {info && <p className="text-green-400">{info}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className={`${btn} flex-1 bg-blue-600 hover:bg-blue-500`}>Log in</button>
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
        {getPlatform() !== 'web' && (
          <button type="button" disabled={busy} className={`${btn} w-full`} onClick={() => void run(signInGoogle)}>
            Continue with Google
          </button>
        )}
      </div>
    </div>
  )
}

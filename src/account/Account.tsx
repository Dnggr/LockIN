import { useState, type FormEvent } from 'react'
import { signOutAndClear } from '../auth/authService'
import { LogoutDialog } from '../auth/LogoutDialog'
import { auth } from '../firebase/app'
import { isLocalMode } from '../firebase/mode'
import { LocalAccount } from '../local/LocalAccount'
import { syncTracker } from '../sync/index'
import { SyncBadge, useSyncStatus } from '../sync/SyncBadge'
import { showToast } from '../ui/toast'
import { changePassword, MIN_PASSWORD, passwordError } from './changePassword'

const field =
  'mt-1 block w-full rounded border border-neutral-300 bg-white px-3 py-2 text-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100'
const btn =
  'rounded border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-900'

function ChangePassword({ email, onClose }: { email: string; onClose(): void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (next.length < MIN_PASSWORD) return setError(`The new password needs at least ${MIN_PASSWORD} characters.`)
    if (next !== again) return setError('The two new passwords are not the same.')
    setError(null)
    setBusy(true)
    try {
      await changePassword(current, next)
      showToast('Password changed')
      onClose()
    } catch (err) {
      setError(passwordError((err as { code?: string } | null)?.code))
      setBusy(false)
    }
  }

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="space-y-3 border-t border-neutral-200 pt-4 dark:border-neutral-800">
      {/* For password managers: which account this is. */}
      <input type="text" autoComplete="username" value={email} readOnly hidden />
      <label className="block text-sm">
        Current password
        <input type="password" autoComplete="current-password" autoFocus required className={field} value={current} onChange={(e) => setCurrent(e.target.value)} />
      </label>
      <label className="block text-sm">
        New password
        <input type="password" autoComplete="new-password" required className={field} value={next} onChange={(e) => setNext(e.target.value)} />
      </label>
      <label className="block text-sm">
        New password again
        <input type="password" autoComplete="new-password" required className={field} value={again} onChange={(e) => setAgain(e.target.value)} />
      </label>
      <p className="text-xs text-neutral-500">Your other devices will ask you to log in again.</p>
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className="rounded bg-blue-600 px-3 py-2 text-sm text-white hover:bg-blue-500 disabled:opacity-50">Save password</button>
        <button type="button" disabled={busy} className={btn} onClick={onClose}>Cancel</button>
      </div>
    </form>
  )
}

function CloudAccount() {
  const user = auth.currentUser
  const status = useSyncStatus(syncTracker)
  const [changing, setChanging] = useState(false)
  const [confirmLogout, setConfirmLogout] = useState(false)
  const email = user?.email ?? ''
  const has = (id: string) => user?.providerData?.some((p) => p.providerId === id) ?? false
  const [google, password] = [has('google.com'), has('password')]

  const logOut = () => {
    if (syncTracker.hasUnsynced()) setConfirmLogout(true)
    else void signOutAndClear()
  }

  return (
    <section aria-labelledby="account-title" className="space-y-4 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
      <h2 id="account-title" className="text-lg font-semibold">Account</h2>
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-blue-600 font-semibold text-white">
          {(email[0] ?? '?').toUpperCase()}
        </span>
        <div className="min-w-0">
          <p className="truncate font-medium" title={email}>{email || 'Logged in'}</p>
          <p className="text-sm text-neutral-500">
            {google && password ? 'Logs in with Google or a password' : google ? 'Logs in with Google' : 'Logs in with email and password'}
          </p>
        </div>
      </div>
      <SyncBadge status={status} onRetry={() => syncTracker.retry()} />
      <div className="flex flex-wrap gap-2">
        {password && !changing && <button type="button" className={btn} onClick={() => setChanging(true)}>Change password</button>}
        <button
          type="button"
          onClick={logOut}
          className="rounded border border-red-500 px-3 py-2 text-sm text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950"
        >
          Log out
        </button>
      </div>
      {changing && <ChangePassword email={email} onClose={() => setChanging(false)} />}
      <p className="text-xs text-neutral-500">
        Logging out removes your notes from this device; they stay in your account. To delete the account, see Your data below.
      </p>
      {confirmLogout && <LogoutDialog onCancel={() => setConfirmLogout(false)} onDiscard={() => void signOutAndClear()} />}
    </section>
  )
}

/** Top of Settings: who is logged in here, or that nobody is. */
export function Account() {
  return isLocalMode() ? <LocalAccount /> : <CloudAccount />
}

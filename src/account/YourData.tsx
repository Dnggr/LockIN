import { beginDeliberateSignOut, cancelDeliberateSignOut } from '../auth/authHealth'
import { deleteUser, getIdTokenResult } from 'firebase/auth'
import { waitForPendingWrites } from 'firebase/firestore'
import { useState } from 'react'
import { signOutAndClear } from '../auth/authService'
import { auth, db } from '../firebase/app'
import { isLocalMode } from '../firebase/mode'
import { LAST_EXPORT_KEY } from '../local/keys'
import { EraseLocal } from '../local/LocalAccount'
import { DesktopBackups } from '../layout/DesktopBackups'
import { MoveLocalData } from '../local/MoveLocalData'
import { usePagesStore } from '../notes/pagesStore'
import { flushAll, isOnline } from '../sync/index'
import { deleteAccount } from './deleteAccount'
import { buildExport } from './exportData'
import { ImportData } from './ImportData'
import { saveExport } from './saveExport'
import { UnusedPictures } from './UnusedPictures'

const field =
  'mt-1 block w-full rounded border border-neutral-300 bg-white px-3 py-2 text-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100'
const btn =
  'rounded border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-900'

const ERRORS = {
  offline: 'You are offline. Connect to the internet to delete your account.',
  relogin: 'For your safety, log out and log in again, then delete your account.',
} as const

export function YourData() {
  const [exporting, setExporting] = useState(false)
  const [exportFailed, setExportFailed] = useState(false)
  const [missing, setMissing] = useState(0)
  const [lastExport, setLastExport] = useState(() => Number(localStorage.getItem(LAST_EXPORT_KEY)) || 0)
  const [confirm, setConfirm] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<keyof typeof ERRORS | 'failed' | null>(null)

  const onExport = async () => {
    setExporting(true)
    setExportFailed(false)
    setMissing(0)
    try {
      if (!(await saveExport(await buildExport(usePagesStore.getState().ctx(), setMissing)))) return
      localStorage.setItem(LAST_EXPORT_KEY, String(Date.now()))
      setLastExport(Date.now())
    } catch (err) {
      console.error('Export failed', err)
      setExportFailed(true)
    } finally {
      setExporting(false)
    }
  }

  const onDelete = async () => {
    const user = auth.currentUser
    if (!user) return
    setDeleting(true)
    setError(null)
    try {
      const result = await deleteAccount({
        ctx: usePagesStore.getState().ctx(),
        online: isOnline,
        authTime: async () => Date.parse((await getIdTokenResult(user)).authTime),
        prepare: async () => {
          flushAll()
          // Edits still queued must reach the server first, or they could re-create a deleted doc.
          let timer: ReturnType<typeof setTimeout>
          const limit = new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error('pending writes timed out')), 20_000) })
          await Promise.race([waitForPendingWrites(db), limit]).finally(() => clearTimeout(timer))
        },
        deleteUser: async () => {
          // deleteUser signs out inside the SDK: the auth watcher must already know it is deliberate.
          beginDeliberateSignOut()
          try {
            await deleteUser(user)
          } catch (err) {
            cancelDeliberateSignOut()
            throw err
          }
        },
        signOut: () => signOutAndClear(),
      })
      if (result === 'failed') setError('failed')
      else if (result !== 'done') setError(result)
    } catch (err) {
      console.error('Delete account failed', err)
      setError('failed')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <section className="space-y-4 border-t border-neutral-200 pt-6 dark:border-neutral-800">
      <h2 className="text-lg font-semibold">Your data</h2>
      <button type="button" onClick={() => void onExport()} disabled={exporting} className={btn}>
        {exporting ? 'Preparing…' : 'Export my data'}
      </button>
      {isLocalMode() && (
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          {lastExport
            ? `Last exported on ${new Date(lastExport).toLocaleDateString()}.`
            : 'You have not exported yet. This device has the only copy, so an export is your backup.'}
        </p>
      )}
      {isLocalMode() && <DesktopBackups />}
      {missing > 0 && !exporting && (
        <p role="alert" className="text-sm text-amber-700 dark:text-amber-300">
          {missing === 1 ? '1 picture is' : `${missing} pictures are`} not in this export, because this device does not have {missing === 1 ? 'it' : 'them'} yet. Connect to the internet and export again.
        </p>
      )}
      {exportFailed && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">Could not prepare the export. Try again.</p>
      )}
      <ImportData />
      <UnusedPictures />
      {!isLocalMode() && <MoveLocalData />}
      {isLocalMode() ? <EraseLocal /> : (
      <div className="space-y-3 rounded border border-red-300 p-4 dark:border-red-900">
        <h3 className="font-semibold text-red-600 dark:text-red-400">Delete account</h3>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          This deletes all your notes, tasks and logs from the cloud and this device. It cannot be undone.
        </p>
        <label className="block text-sm">
          Type DELETE to confirm
          <input className={field} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
        </label>
        <button
          type="button"
          onClick={() => void onDelete()}
          disabled={confirm !== 'DELETE' || deleting}
          className="rounded border border-red-500 px-3 py-2 text-sm text-red-600 hover:bg-red-50 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-950"
        >
          Delete my account
        </button>
        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error === 'failed' ? 'Something went wrong. Try again.' : ERRORS[error]}
          </p>
        )}
      </div>
      )}
    </section>
  )
}

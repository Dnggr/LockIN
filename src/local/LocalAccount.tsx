import { useState } from 'react'
import { eraseLocal, switchMode } from './session'

const btn =
  'rounded border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-900'

/** Settings, without an account: in place of the account. */
export function LocalAccount() {
  return (
    <section className="space-y-2 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
      <h2 className="text-lg font-semibold">Account</h2>
      <p className="text-sm text-neutral-600 dark:text-neutral-400">
        You use LockIN without an account, so everything is on this device only. Log in to sync with your other
        devices; you can bring these notes along.
      </p>
      <button type="button" className={btn} onClick={() => void switchMode('cloud')}>Set up sync</button>
    </section>
  )
}

/** Settings, without an account: in place of Delete account. */
export function EraseLocal() {
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const onErase = async () => {
    setBusy(true)
    setFailed(false)
    try {
      await eraseLocal()
    } catch (err) {
      console.error('Erase failed', err)
      setFailed(true)
      setBusy(false)
    }
  }
  return (
    <div className="space-y-3 rounded border border-red-300 p-4 dark:border-red-900">
      <h3 className="font-semibold text-red-600 dark:text-red-400">Delete everything</h3>
      <p className="text-sm text-neutral-600 dark:text-neutral-400">
        This deletes all your notes, tasks and logs from this device. There is no other copy, so export first if you
        may want them back.
      </p>
      <label className="block text-sm">
        Type DELETE to confirm
        <input
          className="mt-1 block w-full rounded border border-neutral-300 bg-white px-3 py-2 text-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="off"
        />
      </label>
      <button
        type="button"
        onClick={() => void onErase()}
        disabled={confirm !== 'DELETE' || busy}
        className="rounded border border-red-500 px-3 py-2 text-sm text-red-600 hover:bg-red-50 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-950"
      >
        Delete everything
      </button>
      {failed && <p role="alert" className="text-sm text-red-600 dark:text-red-400">Something went wrong. Try again.</p>}
    </div>
  )
}

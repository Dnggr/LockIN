import { useState } from 'react'
import { ImportError } from '../account/importTypes'
import { usePagesStore } from '../notes/pagesStore'
import { hasLocalData } from './localDb'

const btn =
  'rounded border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800'

const DISMISSED_KEY = 'lockin.localPromptDismissed'

function errorText(err: unknown): string {
  if (err instanceof ImportError && err.code === 'offline') return 'You are offline. Connect to the internet and try again.'
  return 'This stopped before the end. Nothing is lost: try again to finish.'
}

/** Logged in, on a device that was used without an account before: offers to bring that data along. */
export function MoveLocalData({ onDismiss }: { onDismiss?: () => void }) {
  const [offered] = useState(hasLocalData)
  const [progress, setProgress] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  if (!offered) return null

  const onMove = async () => {
    setMessage(null)
    setProgress('Adding…')
    try {
      const { moveToAccount } = await import('./moveToAccount')
      const result = await moveToAccount(usePagesStore.getState().ctx(), (n, total) => setProgress(`Adding… ${n} of ${total}`))
      if (!result) setMessage('Close the other LockIN windows, then try again.')
      else if (result.failed > 0) setMessage(`${result.failed} could not be added. They are still on this device.`)
      else {
        setDone(true)
        setMessage('Everything from this device is in your account now.')
      }
    } catch (err) {
      console.error('Moving local data failed', err)
      setMessage(errorText(err))
    } finally {
      setProgress(null)
    }
  }

  return (
    <div className="space-y-2 text-sm">
      {!done && <p>This device has notes and tasks from when you used LockIN without an account.</p>}
      <div role="status">{progress ?? message}</div>
      <div className="flex flex-wrap gap-2">
        {!done && (
          <button type="button" className={btn} disabled={progress !== null} onClick={() => void onMove()}>Add them to my account</button>
        )}
        {onDismiss && (
          <button type="button" className={btn} disabled={progress !== null} onClick={onDismiss}>{done ? 'Close' : 'Not now'}</button>
        )}
      </div>
    </div>
  )
}

/** The same offer above every page, until answered. Settings keeps it after "Not now". */
export function MoveLocalDataBanner() {
  const [open, setOpen] = useState(() => hasLocalData() && localStorage.getItem(DISMISSED_KEY) === null)
  if (!open) return null
  const dismiss = () => {
    if (hasLocalData()) localStorage.setItem(DISMISSED_KEY, '1')
    setOpen(false)
  }
  return (
    <section aria-label="Data on this device" className="border-b border-neutral-200 bg-neutral-50 px-4 py-3 dark:border-neutral-800 dark:bg-neutral-900">
      <MoveLocalData onDismiss={dismiss} />
    </section>
  )
}

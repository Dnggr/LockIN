import { useState } from 'react'
import { isLocalMode } from '../firebase/mode'
import { usePagesStore } from '../notes/pagesStore'
import { isOnline } from '../sync/index'
import type { UnusedImage } from '../trash/unusedImages'

const btn =
  'rounded border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-900'
const muted = 'text-sm text-neutral-600 dark:text-neutral-400'

const count = (n: number) => `${n} picture${n === 1 ? '' : 's'}`
const size = (bytes: number) => (bytes < 950_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`)

/** A picture taken out of a note stays stored, for the note's history. This removes those nothing shows any more. */
export function UnusedPictures() {
  const [busy, setBusy] = useState<'looking' | 'removing' | null>(null)
  const [found, setFound] = useState<UnusedImage[] | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const run = async (phase: 'looking' | 'removing', work: () => Promise<void>) => {
    setMessage('')
    setError('')
    if (!isLocalMode() && !isOnline()) return setError('You are offline. Connect to the internet and try again.')
    setBusy(phase)
    try {
      await work()
    } catch (err) {
      console.error('Unused pictures failed', err)
      setError(phase === 'looking' ? 'Could not look for unused pictures. Try again.' : 'Could not remove the pictures. Try again.')
    } finally {
      setBusy(null)
    }
  }
  const ctx = () => usePagesStore.getState().ctx()

  const look = () => run('looking', async () => {
    const { findUnusedImages } = await import('../trash/unusedImages')
    const list = await findUnusedImages(ctx())
    if (list.length) setFound(list)
    else setMessage('There are no unused pictures.')
  })
  const remove = (list: UnusedImage[]) => run('removing', async () => {
    const { removeUnusedImages } = await import('../trash/unusedImages')
    const n = await removeUnusedImages(ctx(), list)
    setFound(null)
    setMessage(`Removed ${count(n)}.`)
  })

  return (
    <div>
      {!found && (
        <button type="button" onClick={() => void look()} disabled={busy !== null} className={btn}>
          {busy ? 'Looking…' : 'Find unused pictures'}
        </button>
      )}
      {!found && <p className={`mt-1 ${muted}`}>Frees the space of old pictures that no note shows any more.</p>}
      {found && (
        <div className="space-y-3 rounded border border-neutral-300 p-4 dark:border-neutral-700">
          <h3 className="font-semibold">Remove {count(found.length)} ({size(found.reduce((n, f) => n + f.bytes, 0))})?</h3>
          <p className={muted}>No note, template, version history or note in Trash shows {found.length === 1 ? 'it' : 'them'}. This cannot be undone.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" autoFocus onClick={() => setFound(null)} disabled={busy !== null} className={btn}>Keep</button>
            <button type="button" onClick={() => void remove(found)} disabled={busy !== null} className={btn}>{busy ? 'Removing…' : 'Remove'}</button>
          </div>
        </div>
      )}
      <p role="status" className="mt-2 text-sm empty:hidden">{message}</p>
      {error && <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  )
}

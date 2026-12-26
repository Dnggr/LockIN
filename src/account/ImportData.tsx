import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link } from 'react-router'
import { isLocalMode } from '../firebase/mode'
import { usePagesStore } from '../notes/pagesStore'
import { getPlatform } from '../platform'
import { isOnline } from '../sync/index'
import { todayStr } from '../tasks/dates'
import { ImportError, type Found, type MarkdownResult, type RestoreResult } from './importTypes'

const btn =
  'rounded border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-900'
const muted = 'text-sm text-neutral-600 dark:text-neutral-400'

const OTHER = 'The import stopped. What was already added is safe: import the same file again to finish.'
const ERRORS = {
  unreadable: 'LockIN could not read this file. Choose a LockIN export, or Markdown or text files.',
  'too-large': 'This is too large to import at once.',
  empty: 'There is nothing to import in this file.',
  offline: 'You are offline. Restoring a backup needs internet.',
} as const

type Done = { kind: 'backup'; result: RestoreResult } | { kind: 'markdown'; result: MarkdownResult }

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** "1 note, 2 tasks and 3 other items", without the groups that are zero. */
function listCounts({ notes, tasks, other }: RestoreResult['added']): string {
  const parts = [
    notes && plural(notes, 'note'),
    tasks && plural(tasks, 'task'),
    other && plural(other, 'other item'),
  ].filter((part): part is string => !!part)
  const last = parts.pop() ?? ''
  return parts.length ? `${parts.join(', ')} and ${last}` : last
}

function leftOut(found: Found): string {
  const n = found.skipped
  if (found.kind === 'backup') return `${plural(n, 'damaged item')} ${n === 1 ? 'is' : 'are'} left out.`
  return n === 1 ? '1 file that is not a note is left out.' : `${n} files that are not notes are left out.`
}

function restoreSummary({ added, existing, inTrash, failed }: RestoreResult): string {
  const list = listCounts(added)
  const allHere = !list && !failed && existing > 0
  const lines = [list ? `Added ${list}.` : allHere ? 'Everything in this backup is already here.' : 'Nothing was added.']
  if (existing && !allHere) lines.push(`${existing} ${existing === 1 ? 'was' : 'were'} already here.`)
  if (inTrash) {
    const them = inTrash === 1 ? 'it' : 'them'
    const who = existing === 1 ? 'It is' : `${inTrash} of them ${inTrash === 1 ? 'is' : 'are'}`
    lines.push(`${who} in Trash: restore ${them} there.`)
  }
  if (failed) lines.push(`${failed} could not be added.`)
  return lines.join(' ')
}

function markdownSummary({ added, failed, picturesFailed }: MarkdownResult): string {
  const lines = []
  if (added) lines.push(`Added ${plural(added, 'note')}.`)
  if (failed) lines.push(`${failed} could not be added.`)
  if (picturesFailed) lines.push(`${plural(picturesFailed, 'picture')} could not be read.`)
  return lines.join(' ') || 'No notes were added.'
}

function watchOnline(onChange: () => void) {
  window.addEventListener('online', onChange)
  window.addEventListener('offline', onChange)
  return () => {
    window.removeEventListener('online', onChange)
    window.removeEventListener('offline', onChange)
  }
}
const watchNothing = () => () => {}

export function ImportData() {
  const [busy, setBusy] = useState<'reading' | 'writing' | null>(null)
  const [found, setFound] = useState<Found | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** Set at once, unlike state: nothing can start a second run. */
  const running = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const open = useRef<HTMLButtonElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)

  const restoring = busy === 'writing' && found?.kind === 'backup'
  // A write made offline waits instead of failing, so say what it is waiting for.
  const online = useSyncExternalStore(restoring ? watchOnline : watchNothing, isOnline)
  const step = restoring ? (online || isLocalMode() ? 'Restoring…' : 'Waiting for internet…') : 'Adding…'

  useEffect(() => {
    if (found) heading.current?.focus()
  }, [found])
  useEffect(() => {
    // The box, and the focus with it, is gone. Focus moved elsewhere meanwhile is left alone.
    if (done && document.activeElement === document.body) open.current?.focus()
  }, [done])

  const run = async (phase: 'reading' | 'writing', work: () => Promise<void>) => {
    if (running.current) return
    running.current = true
    setBusy(phase)
    setError(null)
    try {
      await work()
    } catch (err) {
      // The expected ones (wrong file, offline) say all there is to say on screen.
      if (!(err instanceof ImportError)) console.error('Import failed', err)
      if (phase === 'writing' && found?.kind === 'markdown') setError('Could not add the notes. Try again.')
      else if (err instanceof ImportError) setError(ERRORS[err.code])
      else setError(phase === 'reading' ? 'Could not read this file. Try again.' : OTHER)
    } finally {
      running.current = false
      setBusy(null)
      setProgress(null)
    }
  }

  const onChoose = (files: File[]) => {
    if (files.length === 0 || running.current) return
    setFound(null)
    setDone(null)
    void run('reading', async () => {
      const { readImport } = await import('./readImport')
      setFound(await readImport(files))
    })
  }

  const onConfirm = (chosen: Found) =>
    void run('writing', async () => {
      if (chosen.kind === 'backup') {
        const { restoreBackup } = await import('./restoreBackup')
        const result = await restoreBackup(usePagesStore.getState().ctx(), chosen.data, (n, total) => setProgress({ done: n, total }))
        setDone({ kind: 'backup', result })
      } else {
        const { importMarkdown } = await import('./importNotes')
        const result = await importMarkdown(usePagesStore.getState().ctx(), chosen.files, (n, total) => setProgress({ done: n, total }), chosen.pictures)
        setDone({ kind: 'markdown', result })
      }
      setFound(null)
    })

  const onCancel = () => {
    setFound(null)
    setError(null)
    open.current?.focus()
  }

  const one = found?.kind === 'markdown' && found.files.length === 1

  return (
    <div>
      <button ref={open} type="button" onClick={() => input.current?.click()} disabled={busy !== null} className={btn}>
        {busy === 'reading' ? 'Reading…' : 'Import'}
      </button>
      <input
        ref={input}
        type="file"
        multiple
        // Android's picker hides .md files when given extensions it does not know.
        accept={getPlatform() === 'android' ? undefined : '.zip,.json,.md,.markdown,.txt,.png,.jpg,.jpeg,.webp,.gif'}
        aria-label="Files to import"
        tabIndex={-1}
        hidden
        onChange={(e) => {
          // Copy first: clearing the value (so the same file can be picked again) empties the list.
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          onChoose(files)
        }}
      />
      <p className={`mt-1 ${muted}`}>Restore a LockIN export, or add Markdown and text files as notes.</p>

      {found && (
        <div className="mt-3 space-y-3 rounded border border-neutral-300 p-4 dark:border-neutral-700">
          <h3 ref={heading} tabIndex={-1} className="font-semibold">
            {found.kind === 'backup' ? 'Restore this backup?' : one ? 'Add this file as a note?' : `Add ${found.files.length} files as notes?`}
          </h3>
          <p className={muted}>
            {found.kind === 'backup'
              ? `It has ${listCounts(found.counts) || 'no items'}. Only what is missing here is added. Nothing here is overwritten or deleted.`
              : one
                ? 'It is added as a new note.'
                : `They are added as new notes under “Imported ${todayStr()}”.`}
          </p>
          {found.kind === 'markdown' && found.pictures.size > 0 && <p className={muted}>{one ? 'The pictures it shows are' : 'The pictures they show are'} added too.</p>}
          {found.skipped > 0 && <p className={muted}>{leftOut(found)}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => onConfirm(found)} disabled={busy !== null} className={btn}>
              {found.kind === 'backup' ? 'Restore' : one ? 'Add note' : 'Add notes'}
            </button>
            <button type="button" onClick={onCancel} disabled={busy !== null} className={btn}>Cancel</button>
          </div>
        </div>
      )}

      {/* Always present, so that screen readers announce what appears in it. */}
      <div role="status" className="text-sm">
        {busy === 'writing' && (
          <p className="mt-3">{progress ? `${step} ${progress.done} of ${progress.total}` : step}</p>
        )}
        {done?.kind === 'backup' && <p className="mt-3">{restoreSummary(done.result)}</p>}
        {done?.kind === 'markdown' && (
          <p className="mt-3">
            {markdownSummary(done.result)}
            {done.result.added > 0 && done.result.openId && (
              <>
                {' '}
                <Link to={`/page/${done.result.openId}`} className="rounded text-blue-700 underline dark:text-blue-300">Open</Link>
              </>
            )}
          </p>
        )}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  )
}

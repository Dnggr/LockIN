import { useState } from 'react'
import { APP_VERSION, DOWNLOAD_URL, isNewer, latestVersion } from './updates'

type State = { kind: 'idle' | 'checking' | 'current' | 'failed' } | { kind: 'newer'; version: string }

/** Nothing is asked until the button is pressed: LockIN contacts no server on its own. */
export function About() {
  const [state, setState] = useState<State>({ kind: 'idle' })
  const check = async () => {
    setState({ kind: 'checking' })
    try {
      const version = await latestVersion()
      setState(isNewer(version, APP_VERSION) ? { kind: 'newer', version } : { kind: 'current' })
    } catch (err) {
      console.error('Update check failed', err)
      setState({ kind: 'failed' })
    }
  }
  const [licenses, setLicenses] = useState<string | null>(null)
  const toggleLicenses = async () => {
    if (licenses !== null) return setLicenses(null)
    try {
      // Written by the build, next to index.html.
      const res = await fetch('licenses.txt')
      const text = await res.text()
      if (!res.ok || !text.startsWith('LockIN')) throw new Error(`licenses.txt: ${res.status}`)
      setLicenses(text)
    } catch (err) {
      console.error('Licenses not loaded', err)
      setLicenses('The licenses could not be loaded. They are at github.com/Dnggr/LockIN.')
    }
  }
  return (
    <section className="space-y-2 border-t border-neutral-200 pt-6 text-sm dark:border-neutral-800">
      <h2 className="text-lg font-semibold">About</h2>
      <p>LockIN {APP_VERSION}</p>
      <button
        type="button"
        disabled={state.kind === 'checking'}
        onClick={() => void check()}
        className="rounded border border-neutral-300 px-3 py-2 hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-900"
      >
        {state.kind === 'checking' ? 'Checking…' : 'Check for updates'}
      </button>
      <p role="status">
        {state.kind === 'current' && 'You have the newest version.'}
        {state.kind === 'failed' && 'Could not check. Connect to the internet and try again.'}
        {state.kind === 'newer' && (
          <>
            LockIN {state.version} is out.{' '}
            <a href={DOWNLOAD_URL} target="_blank" rel="noreferrer" className="text-blue-700 underline dark:text-blue-300">Download it</a>
            {' '}and install it over this one; your notes stay.
          </>
        )}
      </p>
      <p>
        LockIN is free and open source, under the MIT License.{' '}
        <button type="button" aria-expanded={licenses !== null} onClick={() => void toggleLicenses()} className="text-blue-700 underline dark:text-blue-300">
          {licenses === null ? 'Show licenses' : 'Hide licenses'}
        </button>
      </p>
      {licenses !== null && (
        <pre tabIndex={0} aria-label="Licenses" className="max-h-96 overflow-auto rounded border border-neutral-200 p-3 font-mono text-xs whitespace-pre-wrap dark:border-neutral-800">{licenses}</pre>
      )}
    </section>
  )
}

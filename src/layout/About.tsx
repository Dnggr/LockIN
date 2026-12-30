import { useState } from 'react'
import { APP_VERSION } from './updates'
import { isBusy, startUpdate, useUpdateStore } from './updateStore'

/** Nothing is asked until the button is pressed: LockIN contacts no server on its own. */
export function About() {
  const busy = useUpdateStore((s) => isBusy(s.state))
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
        disabled={busy}
        onClick={() => void startUpdate()}
        className="rounded bg-blue-600 px-4 py-2 text-white hover:bg-blue-500 disabled:opacity-50"
      >
        Update LockIN
      </button>
      <p className="text-xs text-neutral-500">Looks for a newer version and installs it. Your notes stay.</p>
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

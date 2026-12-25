import { useState } from 'react'
import rules from '../../firestore.rules?raw'
import { builtInConfig, ownConfig, parseFirebaseConfig, saveOwnConfig, type CloudConfig } from '../firebase/config'

const btn = 'rounded bg-neutral-700 px-3 py-2 text-neutral-100 hover:bg-neutral-600'
const primary = 'rounded bg-blue-600 px-3 py-2 text-white hover:bg-blue-500 disabled:opacity-50'

const SAMPLE = `const firebaseConfig = {
  apiKey: "…",
  authDomain: "…",
  projectId: "…",
  appId: "…",
};`

/** Connects this device to the user's own Firebase project, so a downloaded app can sync. */
export function FirebaseSetup({ onClose, reload = () => location.reload() }: { onClose(): void; reload?: () => void }) {
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null)
  const own = ownConfig()

  const apply = (config: CloudConfig | null) => {
    saveOwnConfig(config)
    reload()
  }
  const onSave = () => {
    const config = parseFirebaseConfig(text)
    if (config) apply(config)
    else setError('This does not have all four values: apiKey, authDomain, projectId and appId.')
  }
  const onCopy = () => {
    // Undefined outside a secure page, where the text below can still be copied by hand.
    const write = navigator.clipboard?.writeText(rules) ?? Promise.reject(new Error('no clipboard'))
    write.then(() => setCopied('yes'), () => setCopied('failed'))
  }

  return (
    <section className="space-y-4 text-sm text-neutral-300">
      <h2 className="text-lg font-semibold text-neutral-100">Sync with your own Firebase</h2>
      <p>
        LockIN has no server of its own. Your notes sync through a free Firebase project that belongs to you. Set it up
        once, on a computer:
      </p>
      <ol className="list-decimal space-y-2 pl-5">
        <li>Open console.firebase.google.com and create a project.</li>
        <li>In Authentication, enable Email/Password.</li>
        <li>Create a Firestore Database in production mode.</li>
        <li>
          In Firestore, open Rules, replace what is there with LockIN's rules, and publish. They keep each account's
          data private to it.
          <button type="button" onClick={onCopy} className="ml-1 text-blue-400 underline">Copy the rules</button>
          <span role="status">{copied === 'yes' && ' Copied.'}</span>
          {copied === 'failed' && (
            <textarea readOnly aria-label="Security rules" rows={6} value={rules} className="mt-2 w-full rounded bg-neutral-800 p-2 font-mono text-xs" />
          )}
        </li>
        <li>In Project settings, under Your apps, add a Web app. Copy the config it shows.</li>
        <li>Paste the config here, on each device you use.</li>
      </ol>
      {own && <p>Now connected to <strong className="text-neutral-100">{own.projectId}</strong>.</p>}
      <label className="block">
        Firebase config
        <textarea
          rows={7}
          spellCheck={false}
          autoCapitalize="off"
          placeholder={SAMPLE}
          value={text}
          onChange={(e) => { setText(e.target.value); setError(null) }}
          className="mt-1 w-full rounded border border-neutral-600 bg-neutral-800 px-3 py-2 font-mono text-xs text-neutral-100"
        />
      </label>
      {error && <p role="alert" className="text-red-400">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onSave} disabled={!text.trim()} className={primary}>Connect</button>
        <button type="button" onClick={onClose} className={btn}>Back</button>
        {own && (
          <button type="button" onClick={() => apply(null)} className={btn}>
            {builtInConfig() ? 'Use the built-in project' : 'Disconnect'}
          </button>
        )}
      </div>
    </section>
  )
}

import { getPlatform } from '../platform'
import { APP_VERSION, DOWNLOAD_URL } from './updates'
import { dismissUpdate, isBusy, startUpdate, useUpdateStore, type UpdateState } from './updateStore'

function words(s: UpdateState): [title: string, detail: string] {
  switch (s.kind) {
    case 'checking': return ['Looking for an update…', '']
    case 'current': return ['You have the newest version.', `LockIN ${APP_VERSION}`]
    case 'offline': return ['Could not check.', 'Connect to the internet and try again.']
    case 'downloading':
      return s.percent < 100
        ? [`Downloading LockIN ${s.version}`, `${s.percent}%`]
        : [`Installing LockIN ${s.version}`, 'Your system may ask for your password.']
    case 'started':
      return getPlatform() === 'android'
        ? [`LockIN ${s.version} is ready.`, 'Tap Update when Android asks.']
        : [`Installing LockIN ${s.version}`, 'LockIN closes and opens again by itself.']
    case 'manual': return [`LockIN ${s.version} is out.`, 'It cannot be installed from here. Download it and install it over this one; your notes stay.']
    case 'permission': return ['Allow LockIN to install apps.', 'Turn it on in the settings that just opened, come back and try again.']
    case 'cancelled': return ['The update was cancelled.', 'Nothing was changed.']
    case 'failed': return ['The update was not installed.', `${s.message} LockIN ${APP_VERSION} still works.`]
    case 'idle': return ['', '']
  }
}

const btn = 'rounded px-3 py-1.5 text-sm'

/** Shown from the press of an Update button until it is closed. The status region stays, so screen readers hear changes. */
export function UpdateCard() {
  const state = useUpdateStore((s) => s.state)
  const [title, detail] = words(state)
  const again = state.kind === 'offline' || state.kind === 'permission' || state.kind === 'cancelled' || state.kind === 'failed'
  const link = state.kind === 'manual' || state.kind === 'failed'
  return (
    <div role="status" aria-label="Update" className="fixed bottom-[calc(var(--bar-h)+1rem)] left-4 z-40 md:bottom-4 md:left-16">
      {state.kind !== 'idle' && (
        <div className="fx-toast w-72 space-y-2 rounded-lg border border-neutral-200 bg-white p-4 text-sm shadow-lg dark:border-neutral-700 dark:bg-neutral-900">
          <p className="font-medium">{title}</p>
          {detail && <p className="text-neutral-600 dark:text-neutral-400">{detail}</p>}
          {state.kind === 'downloading' && (
            <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800">
              <div className="fx-bar h-full bg-blue-600 dark:bg-blue-400" style={{ width: `${state.percent}%` }} />
            </div>
          )}
          {!isBusy(state) && (
            <div className="flex flex-wrap gap-2 pt-1">
              {link && <a href={DOWNLOAD_URL} target="_blank" rel="noreferrer" className={`${btn} bg-blue-600 text-white hover:bg-blue-500`}>Download</a>}
              {again && <button type="button" onClick={() => void startUpdate()} className={`${btn} ${link ? 'border border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800' : 'bg-blue-600 text-white hover:bg-blue-500'}`}>Try again</button>}
              <button type="button" onClick={dismissUpdate} className={`${btn} border border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800`}>Close</button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

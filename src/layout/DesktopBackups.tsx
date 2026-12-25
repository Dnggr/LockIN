import { useEffect, useState } from 'react'
import type { BackupInfo } from '../platform'

/** Desktop app without an account: what the daily copies are and where. */
export function DesktopBackups() {
  const [info, setInfo] = useState<BackupInfo | null>(null)
  useEffect(() => {
    let live = true
    window.lockin?.getBackupInfo?.().then((i) => { if (live) setInfo(i) }).catch(console.error)
    return () => { live = false }
  }, [])
  if (!info) return null
  return (
    <div className="space-y-2 text-sm text-neutral-600 dark:text-neutral-400">
      <p>
        LockIN also keeps a copy for each of the last 7 days you used it, on this computer.{' '}
        {info.last === null ? 'There is none yet.' : `Last one: ${new Date(info.last).toLocaleString()}.`} To go back to
        one, choose it under Import. They do not help if the computer is lost, so export too.
      </p>
      {info.count > 0 && (
        <button type="button" onClick={() => window.lockin?.openBackups()} className="underline underline-offset-2">Open the folder</button>
      )}
    </div>
  )
}

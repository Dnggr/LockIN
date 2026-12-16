import { useEffect, useState } from 'react'
import type { DesktopSettings as Settings } from '../platform'

/** Electron-only device settings, stored by the main process (R10). */
export function DesktopSettings() {
  const [settings, setSettings] = useState<Settings | null>(null)

  useEffect(() => {
    let live = true
    window.lockin?.getDesktopSettings().then((s) => {
      if (live) setSettings(s)
    }).catch(console.error)
    return () => {
      live = false
    }
  }, [])

  const save = (patch: Partial<Settings>) => {
    // A failed save keeps the previous state, so the box shows what is really set.
    window.lockin?.setDesktopSettings(patch).then(setSettings).catch(console.error)
  }

  return (
    <div className="space-y-2 text-sm">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={settings?.keepInTray ?? false}
          disabled={!settings}
          onChange={(e) => save({ keepInTray: e.target.checked })}
        />
        Keep LockIN running in the tray when the window is closed
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={settings?.openAtLogin ?? false}
          disabled={!settings}
          onChange={(e) => save({ openAtLogin: e.target.checked })}
        />
        Start LockIN when I log in
      </label>
      <div className="flex items-center gap-2">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            role="switch"
            checked={settings?.quickCapture ?? false}
            disabled={!settings}
            onChange={(e) => save({ quickCapture: e.target.checked })}
          />
          Quick capture shortcut
        </label>
        <kbd className="text-xs text-neutral-500">Ctrl+Alt+Space</kbd>
      </div>
      {settings?.quickCapture && !settings.registered && (
        <p role="status" className="text-xs text-amber-600 dark:text-amber-400">
          Quick capture shortcut is not available on this desktop.
        </p>
      )}
    </div>
  )
}

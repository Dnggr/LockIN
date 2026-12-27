// Device settings owned by the main process (R10). No Electron import, so it is unit-tested.
import { renameSync, writeFileSync } from 'node:fs'

export interface DesktopSettings {
  keepInTray: boolean
  openAtLogin: boolean
  /** Quick-capture shortcut switched on. */
  quickCapture: boolean
  /** Whether the OS accepted the shortcut right now. */
  registered: boolean
}

export const DEFAULT_KEEP_IN_TRAY = true
export const DEFAULT_QUICK_CAPTURE = true

export interface StoredSettings {
  keepInTray: boolean
  quickCapture: boolean
  /** LockIN added its shortcut to GNOME: if it is gone later, the user removed it there. */
  gnomeShortcut: boolean
}

/** Reads `desktop-settings.json`; a missing file, bad JSON or a wrong type gives that field's default. */
export function parseStoredSettings(json: string | null): StoredSettings {
  type Stored = { keepInTray?: unknown; quickCapture?: unknown; gnomeShortcut?: unknown } | null
  let v = null as Stored
  try {
    v = JSON.parse(json ?? 'null') as Stored
  } catch {
    // keep the defaults
  }
  return {
    keepInTray: typeof v?.keepInTray === 'boolean' ? v.keepInTray : DEFAULT_KEEP_IN_TRAY,
    quickCapture: typeof v?.quickCapture === 'boolean' ? v.quickCapture : DEFAULT_QUICK_CAPTURE,
    gnomeShortcut: v?.gnomeShortcut === true,
  }
}

/**
 * The Linux `~/.config/autostart/lockin.desktop` file (R9). Inside the quoted Exec argument `"`,
 * backtick, `$` and `\` are backslash-escaped, and `%` is doubled (it starts a field code).
 */
export function autostartEntry(exec: string): string {
  const quoted = exec.replace(/["`$\\]/g, '\\$&').replace(/%/g, '%%')
  return `[Desktop Entry]\nType=Application\nName=LockIN\nExec="${quoted}" --hidden\nX-GNOME-Autostart-enabled=true\n`
}

/** An AppImage runs from a temporary mount, so autostart must launch the AppImage file itself. */
export function autostartExec(env: NodeJS.ProcessEnv, execPath: string): string {
  return env.APPIMAGE ?? execPath
}

/** Writes a temp file, then renames it over the target, so a crash never leaves half a file. */
export function writeFileAtomic(file: string, data: string): void {
  const tmp = `${file}.tmp`
  writeFileSync(tmp, data)
  renameSync(tmp, file)
}

// Device settings owned by the main process (R10). No Electron import, so it is unit-tested.
import { renameSync, writeFileSync } from 'node:fs'

export interface DesktopSettings {
  keepInTray: boolean
  openAtLogin: boolean
}

export const DEFAULT_KEEP_IN_TRAY = true

/** Reads `desktop-settings.json`; missing or bad JSON gives the default. */
export function parseStoredSettings(json: string | null): { keepInTray: boolean } {
  try {
    const v = (JSON.parse(json ?? 'null') as { keepInTray?: unknown } | null)?.keepInTray
    return { keepInTray: typeof v === 'boolean' ? v : DEFAULT_KEEP_IN_TRAY }
  } catch {
    return { keepInTray: DEFAULT_KEEP_IN_TRAY }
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

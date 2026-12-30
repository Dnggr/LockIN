// Sandboxed preload: it may only import 'electron' (no Node modules, no relative imports).
import { contextBridge, ipcRenderer } from 'electron'

/** Mirrors ScheduleItem in src/platform.ts. */
interface ScheduleItem {
  id: string
  at: number
  title: string
  body: string
  route: string
}

/** Mirrors DesktopSettings in src/platform.ts. */
interface DesktopSettings {
  keepInTray: boolean
  openAtLogin: boolean
  quickCapture: boolean
  registered: boolean
}

type CaptureResult = { ok: true; where: 'note' | 'task'; label: string } | { ok: false; message: string }

/** Mirrors BackupInfo in electron/backups.ts. */
interface BackupInfo {
  dir: string
  last: number | null
  count: number
}

/** Mirrors UpdateResult in src/platform.ts. */
type UpdateResult = { kind: 'started' | 'manual' | 'permission' | 'cancelled' } | { kind: 'failed'; message: string }

/** Mirrors DesktopBridge in src/platform.ts. */
interface DesktopBridge {
  hostname: string
  setTitleBar(color: string, symbolColor: string): void
  googleSignIn(): Promise<{ idToken: string }>
  onBeforeClose(cb: () => Promise<void>): void
  setReminders(items: ScheduleItem[]): void
  testNotification(): void
  onOpenRoute(cb: (route: string) => void): void
  getDesktopSettings(): Promise<DesktopSettings>
  setDesktopSettings(patch: Partial<DesktopSettings>): Promise<DesktopSettings>
  onHidden(cb: () => void): void
  installUpdate(version: string): Promise<UpdateResult>
  onUpdateProgress(cb: (percent: number) => void): void
  getBackupInfo(): Promise<BackupInfo>
  saveBackup(zip: Uint8Array): Promise<BackupInfo>
  deleteBackups(): Promise<void>
  openBackups(): void
  onCapture(cb: ((text: string) => Promise<CaptureResult>) | null): void
}

let beforeClose: (() => Promise<void>) | null = null
let openRoute: ((route: string) => void) | null = null
let hidden: (() => void) | null = null
let updateProgress: ((percent: number) => void) | null = null
let capture: ((text: string) => Promise<CaptureResult>) | null = null
// A notification click can arrive before the app has signed in and registered its handler
// (the window was just created): keep the route until then.
let pendingRoute: string | null = null

ipcRenderer.on('app:open-route', (_event, route: string) => {
  if (openRoute) openRoute(route)
  else pendingRoute = route
})
// Closed to the tray or minimized: the page stays loaded and "visible", so flush edits as when hidden.
ipcRenderer.on('app:hidden', () => hidden?.())
ipcRenderer.on('update:progress', (_event, percent: number) => updateProgress?.(percent))

// Quick capture: main forwards the text with a request id; no handler means not signed in.
ipcRenderer.on('capture:request', async (_event, id: number, text: string) => {
  let result: CaptureResult = { ok: false, message: 'Log in to LockIN first.' }
  try {
    if (capture) result = await capture(text)
  } catch (err) {
    console.error('Quick capture failed', err)
    result = { ok: false, message: 'Could not save. Try again.' }
  }
  ipcRenderer.send('capture:reply', id, result)
})

ipcRenderer.on('app:before-close', async () => {
  try {
    await beforeClose?.()
  } catch (err) {
    console.error('Flush before close failed', err)
  } finally {
    ipcRenderer.send('app:close-ready')
  }
})

const bridge: DesktopBridge = {
  hostname: String(ipcRenderer.sendSync('app:hostname') ?? ''),
  setTitleBar(color, symbolColor) {
    ipcRenderer.send('window:title-bar', color, symbolColor)
  },
  async googleSignIn() {
    try {
      return (await ipcRenderer.invoke('auth:google')) as { idToken: string }
    } catch (err) {
      // ipcRenderer.invoke wraps errors as "Error invoking remote method 'auth:google': Error: ...".
      const raw = err instanceof Error ? err.message : String(err)
      throw new Error(raw.replace(/^Error invoking remote method '[^']*': (Error: )?/, ''))
    }
  },
  onBeforeClose(cb) {
    beforeClose = cb
  },
  setReminders(items) {
    ipcRenderer.send('reminders:set', items)
  },
  testNotification() {
    ipcRenderer.send('reminders:test')
  },
  onOpenRoute(cb) {
    openRoute = cb
    if (pendingRoute !== null) {
      const route = pendingRoute
      pendingRoute = null
      cb(route)
    }
  },
  getDesktopSettings() {
    return ipcRenderer.invoke('settings:get') as Promise<DesktopSettings>
  },
  setDesktopSettings(patch) {
    return ipcRenderer.invoke('settings:set', patch) as Promise<DesktopSettings>
  },
  getBackupInfo() {
    return ipcRenderer.invoke('backup:info') as Promise<BackupInfo>
  },
  saveBackup(zip) {
    return ipcRenderer.invoke('backup:save', zip) as Promise<BackupInfo>
  },
  deleteBackups() {
    return ipcRenderer.invoke('backup:delete') as Promise<void>
  },
  openBackups() {
    ipcRenderer.send('backup:open')
  },
  onHidden(cb) {
    hidden = cb
  },
  installUpdate(version) {
    return ipcRenderer.invoke('update:install', version) as Promise<UpdateResult>
  },
  onUpdateProgress(cb) {
    updateProgress = cb
  },
  onCapture(cb) {
    capture = cb
  },
}

contextBridge.exposeInMainWorld('lockin', bridge)

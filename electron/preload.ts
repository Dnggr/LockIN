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
}

/** Mirrors DesktopBridge in src/platform.ts. */
interface DesktopBridge {
  hostname: string
  googleSignIn(): Promise<{ idToken: string }>
  onBeforeClose(cb: () => Promise<void>): void
  setReminders(items: ScheduleItem[]): void
  testNotification(): void
  onOpenRoute(cb: (route: string) => void): void
  getDesktopSettings(): Promise<DesktopSettings>
  setDesktopSettings(patch: Partial<DesktopSettings>): Promise<DesktopSettings>
  onHidden(cb: () => void): void
}

let beforeClose: (() => Promise<void>) | null = null
let openRoute: ((route: string) => void) | null = null
let hidden: (() => void) | null = null
// A notification click can arrive before the app has signed in and registered its handler
// (the window was just created): keep the route until then.
let pendingRoute: string | null = null

ipcRenderer.on('app:open-route', (_event, route: string) => {
  if (openRoute) openRoute(route)
  else pendingRoute = route
})
// Closed to the tray or minimized: the page stays loaded and "visible", so flush edits as when hidden.
ipcRenderer.on('app:hidden', () => hidden?.())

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
  onHidden(cb) {
    hidden = cb
  },
}

contextBridge.exposeInMainWorld('lockin', bridge)

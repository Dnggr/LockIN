import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { hostname } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, ipcMain, Menu, nativeImage, net, Notification, powerMonitor, protocol, shell, Tray } from 'electron'
import { GOOGLE_DESKTOP_CLIENT_ID, GOOGLE_DESKTOP_CLIENT_SECRET } from './generated/config'
import { isAppUrl, resolveAppFile } from './appUrls'
import { autostartEntry, autostartExec, parseStoredSettings, writeFileAtomic, type DesktopSettings } from './desktopSettings'
import { googleSignIn } from './googleAuth'
import { CHECK_EVERY_MS, dueNow, lateBody, pruneFired, type ScheduleItem } from './reminderSchedule'

const APP_ORIGIN = 'app://lockin/'
const CLOSE_TIMEOUT_MS = 3000
// Packaged builds never load a dev server, whatever the environment says.
const devServerUrl = app.isPackaged ? undefined : process.env.VITE_DEV_SERVER_URL

// A stable, secure, standard origin, so IndexedDB (Firestore's cache) and fetch work and the
// storage location never changes between versions. Must run before `ready`.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
])

let mainWindow: BrowserWindow | null = null
// Set by Quit (tray) and before-quit: the next window close really closes (R8).
let quitting = false
let keepInTray = true
// Kept referenced, or the tray icon is garbage collected.
let tray: Tray | null = null

if (process.platform === 'win32') app.setAppUserModelId('com.lockin.app')

// One instance only: two owners of the IndexedDB cache would break persistentSingleTabManager
// (forceOwnership is only safe because of this lock).
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    // Can fire before the first window exists; wait for ready, then focus or create (never two).
    void app.whenReady().then(showWindow)
  })
  app.whenReady().then(() => {
    keepInTray = loadSettings().keepInTray
    serveDist()
    registerIpc()
    createTray()
    // Autostart passes --hidden: load the window without showing it, only when the tray can open it.
    createWindow(!(keepInTray && tray && process.argv.includes('--hidden')))
    startReminders()
  })
  app.on('before-quit', () => {
    quitting = true
  })
  app.on('window-all-closed', () => app.quit())
}

/** Serves dist/ at app://lockin/, never outside it. */
function serveDist(): void {
  const distDir = path.join(app.getAppPath(), 'dist')
  protocol.handle('app', async (request) => {
    const r = resolveAppFile(request.url, distDir)
    if (r.status !== 200) return new Response(r.status === 403 ? 'Forbidden' : r.status === 400 ? 'Bad request' : 'Not found', { status: r.status })
    const file = r.file
    try {
      return await net.fetch(pathToFileURL(file).toString())
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
}

function registerIpc(): void {
  ipcMain.on('app:hostname', (event) => {
    event.returnValue = hostname()
  })
  ipcMain.handle('auth:google', () => googleSignIn(GOOGLE_DESKTOP_CLIENT_ID, GOOGLE_DESKTOP_CLIENT_SECRET))
  ipcMain.on('reminders:set', (event, items: unknown) => {
    if (event.sender !== mainWindow?.webContents || !Array.isArray(items)) return
    reminders = items.filter(isScheduleItem)
    checkReminders()
  })
  ipcMain.on('reminders:test', (event) => {
    if (event.sender === mainWindow?.webContents) showNotification('LockIN', 'Reminders are working.')
  })
  ipcMain.handle('settings:get', () => getSettings())
  ipcMain.handle('settings:set', (event, patch: Partial<DesktopSettings> | null) => {
    if (event.sender !== mainWindow?.webContents) return getSettings()
    if (typeof patch?.keepInTray === 'boolean') {
      keepInTray = patch.keepInTray
      try {
        writeFileAtomic(settingsFile(), JSON.stringify({ keepInTray }))
      } catch (err) {
        console.error('Could not save desktop settings', err)
      }
    }
    if (typeof patch?.openAtLogin === 'boolean') setOpenAtLogin(patch.openAtLogin)
    return getSettings()
  })
}

// Device settings (R10): close-to-tray in <userData>/desktop-settings.json, autostart read from the OS.
function settingsFile(): string {
  return path.join(app.getPath('userData'), 'desktop-settings.json')
}

function loadSettings(): { keepInTray: boolean } {
  try {
    return parseStoredSettings(readFileSync(settingsFile(), 'utf8'))
  } catch {
    return parseStoredSettings(null)
  }
}

function getSettings(): DesktopSettings {
  return { keepInTray, openAtLogin: getOpenAtLogin() }
}

function autostartFile(): string {
  return path.join(app.getPath('home'), '.config', 'autostart', 'lockin.desktop')
}

function getOpenAtLogin(): boolean {
  if (process.platform === 'linux') return existsSync(autostartFile())
  return app.getLoginItemSettings({ args: ['--hidden'] }).openAtLogin
}

// R9: Linux uses an XDG autostart entry; Windows (and macOS) the OS login item.
function setOpenAtLogin(on: boolean): void {
  try {
    if (process.platform !== 'linux') {
      app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] })
    } else if (on) {
      mkdirSync(path.dirname(autostartFile()), { recursive: true })
      writeFileAtomic(autostartFile(), autostartEntry(autostartExec(process.env, process.execPath)))
    } else {
      rmSync(autostartFile(), { force: true })
    }
  } catch (err) {
    console.error('Could not change autostart', err)
  }
}

// R8: a context menu, because tray clicks are unreliable on Linux.
function createTray(): void {
  try {
    const icon = nativeImage.createFromPath(path.join(app.getAppPath(), 'build', 'icon.png'))
    // No icon file: an invisible tray would leave LockIN unreachable, so close-to-tray stays off.
    if (icon.isEmpty()) {
      console.error('Tray icon not found; closing the window quits LockIN')
      return
    }
    tray = new Tray(icon.resize({ width: 24, height: 24 }))
    tray.setToolTip('LockIN')
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Open LockIN', click: showWindow },
        { label: 'Quit', click: quitApp },
      ]),
    )
  } catch (err) {
    console.error('Could not create the tray icon', err)
  }
}

/** Quit runs the close handshake (pending edits flushed), then window-all-closed quits. */
function quitApp(): void {
  quitting = true
  if (mainWindow) mainWindow.close()
  else app.quit()
}

/** Shows, restores and focuses the window, creating it if needed (never two). */
function showWindow(): void {
  if (!mainWindow) return createWindow(true)
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

// Reminders (R7): the renderer pushes the list, main checks it on an interval (never throttled,
// survives sleep) and shows the notifications. `fired` marks each id once per device, on disk.
let reminders: ScheduleItem[] = []
let fired: Record<string, number> = {}
// Shown notifications are kept referenced, or their click handler can be garbage collected.
const shownNotifications = new Set<Notification>()
let warnedUnsupported = false

function firedFile(): string {
  return path.join(app.getPath('userData'), 'reminders-fired.json')
}

function startReminders(): void {
  try {
    fired = pruneFired(JSON.parse(readFileSync(firedFile(), 'utf8')) as Record<string, number>, Date.now())
  } catch {
    fired = {}
  }
  setInterval(checkReminders, CHECK_EVERY_MS)
  powerMonitor.on('resume', checkReminders)
}

function checkReminders(): void {
  const now = Date.now()
  const due = dueNow(reminders, fired, now)
  if (due.length === 0) return
  // Mark fired (and save) before showing, so a crash or relaunch never shows one twice.
  for (const item of due) fired[item.id] = now
  fired = pruneFired(fired, now)
  try {
    writeFileAtomic(firedFile(), JSON.stringify(fired))
  } catch (err) {
    console.error('Could not save fired reminders', err)
  }
  for (const item of due) showNotification(item.title, lateBody(item, now), item.route)
}

function showNotification(title: string, body: string, route?: string): void {
  if (!Notification.isSupported()) {
    if (!warnedUnsupported) console.warn('Notifications are not supported here; reminders are not shown.')
    warnedUnsupported = true
    return
  }
  const n = new Notification({ title, body })
  shownNotifications.add(n)
  n.on('click', () => {
    shownNotifications.delete(n)
    if (route) openRoute(route)
    else showWindow()
  })
  n.on('close', () => shownNotifications.delete(n))
  n.show()
}

/** Shows the window and opens the route, after the page has loaded if the window was just created. */
function openRoute(route: string): void {
  showWindow()
  const contents = mainWindow?.webContents
  if (!contents) return
  if (contents.isLoading()) contents.once('did-finish-load', () => contents.send('app:open-route', route))
  else contents.send('app:open-route', route)
}

function isScheduleItem(x: unknown): x is ScheduleItem {
  const i = x as ScheduleItem
  return (
    typeof i === 'object' && i !== null && typeof i.id === 'string' && typeof i.at === 'number' &&
    typeof i.title === 'string' && typeof i.body === 'string' && typeof i.route === 'string'
  )
}

function openInBrowser(url: string): void {
  if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
}

function createWindow(show = true): void {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    show,
    title: 'LockIN',
    backgroundColor: '#111111',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Keeps the renderer's timers running while hidden in the tray.
      backgroundThrottling: false,
    },
  })
  mainWindow = win

  // Links never open inside the app window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    openInBrowser(url)
    return { action: 'deny' }
  })
  // A reload (logout, account switch) drops the old account's schedule before the login screen
  // shows (Review Focus 4). did-navigate fires only for committed main-frame cross-document
  // navigations: hash route changes keep the list, and one blocked by will-navigate never commits.
  win.webContents.on('did-navigate', () => {
    reminders = []
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (isAppUrl(url, devServerUrl)) return
    event.preventDefault()
    openInBrowser(url)
  })

  // Close handshake: hold the close until the renderer has flushed pending edits into the local
  // Firestore queue (app:close-ready), or at most 3 s.
  let closeRequested = false
  win.on('close', (event) => {
    if (win.isDestroyed()) return
    event.preventDefault()
    // Close to tray (R8): hide, and let the renderer flush edits as when the app is hidden.
    // Without a tray (it failed to create) closing quits, so LockIN never runs unreachable.
    if (!quitting && keepInTray && tray) {
      win.hide()
      win.webContents.send('app:hidden')
      return
    }
    if (closeRequested) return
    closeRequested = true
    let timer: NodeJS.Timeout | undefined
    const done = (): void => {
      clearTimeout(timer)
      ipcMain.removeListener('app:close-ready', onReady)
      if (!win.isDestroyed()) win.destroy()
    }
    const onReady = (e: Electron.IpcMainEvent): void => {
      if (e.sender === win.webContents) done()
    }
    ipcMain.on('app:close-ready', onReady)
    timer = setTimeout(done, CLOSE_TIMEOUT_MS)
    win.webContents.send('app:before-close')
  })
  // backgroundThrottling is off, so a minimized page stays "visible": flush as when hidden (F4).
  win.on('minimize', () => win.webContents.send('app:hidden'))
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
  })

  if (devServerUrl) void win.loadURL(devServerUrl)
  else void win.loadURL(`${APP_ORIGIN}index.html`)
}

import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { hostname } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage, nativeTheme, net, Notification, powerMonitor, protocol, screen, shell, Tray } from 'electron'
import { keepGoogleClient } from './googleClient'
import { GOOGLE_DESKTOP_CLIENT_ID, GOOGLE_DESKTOP_CLIENT_SECRET } from './generated/config'
import { backupInfo, deleteBackups, isZip, saveBackup } from './backups'
import { isAppUrl, resolveAppFile } from './appUrls'
import { CAPTURE_HEIGHT, CAPTURE_WIDTH, centerIn, isSender, mergeFeatures, shouldHideOnBlur, toggleAction, NOT_READY, NOT_SIGNED_IN, PendingReplies, validateCaptureText } from './captureLogic'
import { autostartEntry, autostartExec, parseStoredSettings, writeFileAtomic, type DesktopSettings, type StoredSettings } from './desktopSettings'
import { addGnomeShortcut, CAPTURE_FLAG, gsettings, hasGnomeShortcut, isGnomeWayland, removeGnomeShortcut } from './gnomeShortcut'
import { googleSignIn } from './googleAuth'
import { CHECK_EVERY_MS, dueNow, lateBody, pruneFired, type ScheduleItem } from './reminderSchedule'
import { download, findFile, installerName, isNewer, isVersion, linuxCommand, linuxResult, WINDOWS_ARGS, type UpdateResult } from './updater'

const APP_ORIGIN = 'app://lockin/'
const CLOSE_TIMEOUT_MS = 3000
// The page's own top bar (--titlebar-h in src/index.css), less its bottom line.
const TITLE_BAR_HEIGHT = 35
const CAPTURE_SHORTCUT = 'Control+Alt+Space'
// Packaged builds never load a dev server, whatever the environment says.
const devServerUrl = app.isPackaged ? undefined : process.env.VITE_DEV_SERVER_URL

// Lets the global shortcut work under Wayland (the desktop portal; GNOME has its own way, gnomeShortcut.ts), merged with any value
// already given on the command line. Must run before `ready`.
app.commandLine.appendSwitch('enable-features', mergeFeatures(app.commandLine.getSwitchValue('enable-features'), 'GlobalShortcutsPortal'))

// A stable, secure, standard origin, so IndexedDB (Firestore's cache) and fetch work and the
// storage location never changes between versions. Must run before `ready`.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    // codeCache: Chromium keeps the compiled scripts between starts, as it does for websites (about 50 ms sooner).
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, codeCache: true },
  },
])

let mainWindow: BrowserWindow | null = null
// Set by Quit (tray) and before-quit: the next window close really closes (R8).
let quitting = false
let keepInTray = true
// Quick capture (Task 9): a separate tiny page, never the app, so it cannot take over Firestore's cache.
let quickCapture = true
let shortcutRegistered = false
// How the shortcut was registered, and whether GNOME has it (kept in the settings file).
let viaPortal = false
let gnomeShortcut = false
let shortcutWork: Promise<void> = Promise.resolve()
let captureWin: BrowserWindow | null = null
const captureReplies = new PendingReplies()
let lastPresentAt = 0
let presentPending = false
// Kept referenced, or the tray icon is garbage collected.
let tray: Tray | null = null

if (process.platform === 'win32') app.setAppUserModelId('com.lockin.app')

// One instance only: two owners of the IndexedDB cache would break persistentSingleTabManager
// (forceOwnership is only safe because of this lock).
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    // Can fire before the first window exists; wait for ready, then focus or create (never two).
    // GNOME's shortcut runs `lockin --capture`. When LockIN is not running, that just starts it.
    void app.whenReady().then(argv.includes(CAPTURE_FLAG) ? toggleCapture : showWindow)
  })
  app.whenReady().then(() => {
    const stored = loadSettings()
    keepInTray = stored.keepInTray
    quickCapture = stored.quickCapture
    gnomeShortcut = stored.gnomeShortcut
    serveDist()
    registerIpc()
    createTray()
    // Autostart passes --hidden: load the window without showing it, only when the tray can open it.
    createWindow(!(keepInTray && tray && process.argv.includes('--hidden')))
    startReminders()
    void applyShortcut()
    // The installer of the last update; while that still runs, Windows keeps the file until next time.
    try {
      rmSync(updateDir(), { recursive: true, force: true })
    } catch {}
    // Smoke test only (npm run check:capture): real global key events cannot be sent.
    if (!app.isPackaged && process.env.LOCKIN_E2E_CAPTURE === '1') app.on('lockin:toggle-capture' as never, toggleCapture)
  })
  app.on('before-quit', () => {
    quitting = true
    destroyCapture()
  })
  app.on('will-quit', () => {
    // GNOME's own shortcut stays: adding it once is what avoids asking at every start.
    if (viaPortal) globalShortcut.unregister(CAPTURE_SHORTCUT)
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
  ipcMain.on('window:title-bar', (event, color: unknown, symbolColor: unknown) => {
    const hex = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)
    if (!mainWindow || event.sender !== mainWindow.webContents || !hex(color) || !hex(symbolColor)) return
    mainWindow.setTitleBarOverlay({ color, symbolColor, height: TITLE_BAR_HEIGHT })
    mainWindow.setBackgroundColor(color)
  })
  const google = keepGoogleClient(path.join(app.getPath('userData'), 'google-login.json'), { id: GOOGLE_DESKTOP_CLIENT_ID, secret: GOOGLE_DESKTOP_CLIENT_SECRET })
  ipcMain.handle('auth:google', () => googleSignIn(google.id, google.secret))
  ipcMain.on('reminders:set', (event, items: unknown) => {
    if (event.sender !== mainWindow?.webContents || !Array.isArray(items)) return
    reminders = items.filter(isScheduleItem)
    checkReminders()
  })
  ipcMain.on('reminders:test', (event) => {
    if (event.sender === mainWindow?.webContents) showNotification('LockIN', 'Reminders are working.')
  })
  ipcMain.handle('capture:submit', (event, raw: unknown) => submitCapture(event.sender, raw))
  ipcMain.on('capture:hide', (event) => {
    if (isSender(event.sender, captureContents())) hideCapture()
  })
  ipcMain.on('capture:reply', (event, id: unknown, result: unknown) => {
    if (isSender(event.sender, mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents : null)) captureReplies.reply(id, result)
  })
  ipcMain.handle('update:install', (event, version: unknown): Promise<UpdateResult> | UpdateResult => {
    if (event.sender !== mainWindow?.webContents || !isVersion(version) || !isNewer(version, app.getVersion())) return { kind: 'failed', message: 'There is nothing to install.' }
    // One at a time, whoever asks.
    return (updating ??= installUpdate(version).finally(() => { updating = null }))
  })
  ipcMain.handle('backup:info', () => backupInfo(backupDir()))
  ipcMain.handle('backup:save', (event, zip: unknown) => {
    if (event.sender !== mainWindow?.webContents || !isZip(zip)) throw new Error('Not a backup')
    return saveBackup(backupDir(), zip, new Date())
  })
  ipcMain.handle('backup:delete', (event) => {
    if (event.sender === mainWindow?.webContents) deleteBackups(backupDir())
  })
  ipcMain.on('backup:open', (event) => {
    if (event.sender === mainWindow?.webContents) void shell.openPath(backupDir())
  })
  ipcMain.handle('settings:get', async () => {
    await shortcutWork
    return getSettings()
  })
  ipcMain.handle('settings:set', async (event, patch: Partial<DesktopSettings> | null) => {
    if (event.sender !== mainWindow?.webContents) return getSettings()
    if (typeof patch?.keepInTray === 'boolean' || typeof patch?.quickCapture === 'boolean') {
      if (typeof patch.keepInTray === 'boolean') keepInTray = patch.keepInTray
      if (typeof patch.quickCapture === 'boolean') quickCapture = patch.quickCapture
      saveSettings()
      // Only its own change: another setting must not add back a shortcut removed in GNOME Settings.
      if (typeof patch.quickCapture === 'boolean') await applyShortcut(true)
    }
    if (typeof patch?.openAtLogin === 'boolean') setOpenAtLogin(patch.openAtLogin)
    return getSettings()
  })
}

// In the app's own folder, not Documents: Windows often uploads that one to OneDrive.
function backupDir(): string {
  return path.join(app.getPath('userData'), 'backups')
}

// Device settings (R10): close-to-tray in <userData>/desktop-settings.json, autostart read from the OS.
function settingsFile(): string {
  return path.join(app.getPath('userData'), 'desktop-settings.json')
}

function loadSettings(): StoredSettings {
  try {
    return parseStoredSettings(readFileSync(settingsFile(), 'utf8'))
  } catch {
    return parseStoredSettings(null)
  }
}

function saveSettings(): void {
  try {
    const stored: StoredSettings = { keepInTray, quickCapture, gnomeShortcut }
    writeFileAtomic(settingsFile(), JSON.stringify(stored))
  } catch (err) {
    console.error('Could not save desktop settings', err)
  }
}

function getSettings(): DesktopSettings {
  return { keepInTray, openAtLogin: getOpenAtLogin(), quickCapture, registered: shortcutRegistered }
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
    const icon = nativeImage.createFromPath(path.join(app.getAppPath(), 'build', 'tray.png'))
    // No icon file: an invisible tray would leave LockIN unreachable, so close-to-tray stays off.
    if (icon.isEmpty()) {
      console.error('Tray icon not found; closing the window quits LockIN')
      return
    }
    tray = new Tray(icon)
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

/** The first time closing only hides the window, say so: otherwise LockIN seems to have quit. */
function explainTray(): void {
  const file = path.join(app.getPath('userData'), 'tray-explained')
  if (existsSync(file)) return
  try {
    writeFileAtomic(file, '')
  } catch (err) {
    console.error('Could not save that the tray was explained', err)
    return
  }
  showNotification('LockIN is still running', 'It stays in the tray so reminders work. To exit, choose Quit in its menu. You can change this in Settings.')
}

/** Quit runs the close handshake (pending edits flushed), then window-all-closed quits. */
function quitApp(): void {
  quitting = true
  destroyCapture()
  if (mainWindow) mainWindow.close()
  else app.quit()
}

let updating: Promise<UpdateResult> | null = null

function updateDir(): string {
  return path.join(app.getPath('userData'), 'updates')
}

async function installUpdate(version: string): Promise<UpdateResult> {
  const name = installerName(process.platform, app.isPackaged, process.env, process.execPath)
  if (!name) return { kind: 'manual' }
  const get = (url: string, init: RequestInit): Promise<Response> => net.fetch(url, init)
  let file: string
  try {
    file = await download(get, await findFile(get, version, name), updateDir(), name, (percent) => mainWindow?.webContents.send('update:progress', percent))
  } catch (err) {
    console.error('Update not downloaded', err)
    return { kind: 'failed', message: 'The download did not work.' }
  }
  if (process.platform === 'win32') {
    // Started last, when pending edits are saved and the files are free.
    app.once('quit', () => spawn(file, WINDOWS_ARGS, { detached: true, stdio: 'ignore' }).unref())
  } else {
    const result = await new Promise<UpdateResult>((resolve) => {
      const child = spawn(...linuxCommand(file), { stdio: ['ignore', 'ignore', 'inherit'] })
      // No pkexec on this system.
      child.once('error', () => resolve({ kind: 'manual' }))
      child.once('exit', (code) => resolve(linuxResult(code)))
    })
    if (result.kind !== 'started') return result
    app.relaunch()
  }
  // After the page has its answer.
  setTimeout(quitApp, 500)
  return { kind: 'started' }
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
  if (/^(https?:\/\/|mailto:|tel:)/i.test(url)) void shell.openExternal(url)
}

function createWindow(show = true): void {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    show,
    title: 'LockIN',
    backgroundColor: '#111111',
    // The page draws the top bar; the system adds its buttons, in the theme's colors. The default menu is then not
    // shown, but its shortcuts (copy, zoom, reload, full screen) work.
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#171717', symbolColor: '#f5f5f5', height: TITLE_BAR_HEIGHT },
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
      explainTray()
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
  // Windows logoff/shutdown: never hide to tray or hold the close (that blocks the session end);
  // ask the renderer to flush pending edits right away, since the process may be killed soon after.
  win.on('query-session-end', () => {
    quitting = true
    if (!win.isDestroyed()) win.webContents.send('app:hidden')
  })
  win.on('session-end', () => {
    quitting = true
    if (!win.isDestroyed()) win.webContents.send('app:hidden')
  })
  // backgroundThrottling is off, so a minimized page stays "visible": flush as when hidden (F4).
  win.on('minimize', () => win.webContents.send('app:hidden'))
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
    // A hidden capture window must never keep the app alive (window-all-closed).
    destroyCapture()
  })

  if (devServerUrl) void win.loadURL(devServerUrl)
  else void win.loadURL(`${APP_ORIGIN}index.html`)
}

// ---- Quick capture ----

function captureContents(): Electron.WebContents | null {
  return captureWin && !captureWin.isDestroyed() ? captureWin.webContents : null
}

/** Registers or unregisters the shortcut to match the setting, one change at a time. `chosen`: the user just set it. */
function applyShortcut(chosen = false): Promise<void> {
  // Test runs must not change this computer's shortcuts.
  if (process.env.LOCKIN_NO_SHORTCUT === '1') return Promise.resolve()
  shortcutWork = shortcutWork.then(async () => {
    if (!quickCapture) destroyCapture()
    if (isGnomeWayland(process.platform, process.env)) {
      // An unpackaged run has no program GNOME could start.
      if (app.isPackaged) await applyGnomeShortcut(chosen)
    } else applyPortalShortcut()
    if (quickCapture && !shortcutRegistered) console.warn('Quick capture shortcut is not available on this desktop.')
  })
  return shortcutWork
}

async function applyGnomeShortcut(chosen: boolean): Promise<void> {
  try {
    // Removed in GNOME Settings since LockIN added it: that is the user switching it off.
    if (quickCapture && gnomeShortcut && !chosen && !(await hasGnomeShortcut(gsettings))) quickCapture = false
    if (quickCapture) await addGnomeShortcut(gsettings, autostartExec(process.env, process.execPath))
    else await removeGnomeShortcut(gsettings)
    shortcutRegistered = quickCapture
    if (gnomeShortcut !== quickCapture) {
      gnomeShortcut = quickCapture
      saveSettings()
    }
  } catch (err) {
    console.error('Could not change the GNOME shortcut', err)
    shortcutRegistered = false
  }
}

function applyPortalShortcut(): void {
  if (quickCapture && !viaPortal) {
    try {
      viaPortal = globalShortcut.register(CAPTURE_SHORTCUT, toggleCapture)
    } catch (err) {
      console.error('Could not register the quick capture shortcut', err)
    }
  } else if (!quickCapture && viaPortal) {
    globalShortcut.unregister(CAPTURE_SHORTCUT)
    viaPortal = false
  }
  shortcutRegistered = viaPortal
}

function createCapture(): BrowserWindow {
  const win = new BrowserWindow({
    width: CAPTURE_WIDTH,
    height: CAPTURE_HEIGHT,
    show: false,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    title: 'LockIN capture',
    backgroundColor: '#111111',
    webPreferences: {
      preload: path.join(__dirname, 'capturePreload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  captureWin = win
  presentPending = false
  win.removeMenu()
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.on('blur', () => {
    // A blur just after showing is the window manager settling focus, not the user leaving.
    if (!win.isDestroyed() && shouldHideOnBlur(Date.now(), lastPresentAt)) win.hide()
  })
  win.on('closed', () => {
    if (captureWin === win) captureWin = null
  })
  void win.loadURL(devServerUrl ? `${devServerUrl}/capture.html` : `${APP_ORIGIN}capture.html`)
  return win
}

function toggleCapture(): void {
  if (quitting) return
  const win = captureWin && !captureWin.isDestroyed() ? captureWin : createCapture()
  // Visible but not focused (Wayland refused focus, or another window took it): focus, do not hide.
  if (toggleAction(win.isVisible(), win.isFocused()) === 'hide') {
    win.hide()
    return
  }
  const present = (): void => {
    presentPending = true
    // The page shares the main window's localStorage: match the window background to the saved theme
    // so a light-theme user does not see a dark flash.
    void win.webContents
      .executeJavaScript("localStorage.getItem('lockin.theme')")
      .catch(() => null)
      .then((t: unknown) => {
        if (win.isDestroyed()) return
        const dark = t === 'light' || t === 'sepia' ? false : t === 'system' ? nativeTheme.shouldUseDarkColors : true
        win.setBackgroundColor(dark ? '#111111' : '#ffffff')
        showCapture()
      })
  }
  const showCapture = (): void => {
    presentPending = false
    if (win.isDestroyed()) return
    lastPresentAt = Date.now()
    // On the display the cursor is on, and re-centred each time (the cursor may have moved).
    const { x, y } = centerIn(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea)
    win.setBounds({ x, y, width: CAPTURE_WIDTH, height: CAPTURE_HEIGHT })
    win.show()
    win.focus()
    win.webContents.send('capture:shown')
  }
  if (win.webContents.isLoading()) {
    if (presentPending) return
    presentPending = true
    win.webContents.once('did-finish-load', present)
  } else if (!presentPending) present()
}

function hideCapture(): void {
  if (captureWin && !captureWin.isDestroyed()) captureWin.hide()
}

function destroyCapture(): void {
  const win = captureWin
  captureWin = null
  if (win && !win.isDestroyed()) win.destroy()
}

/** Validates a submit from the capture window and hands it to the main window's renderer. */
async function submitCapture(sender: Electron.WebContents, raw: unknown): Promise<{ ok: boolean; [k: string]: unknown }> {
  if (!isSender(sender, captureContents())) return { ok: false, message: NOT_READY }
  const text = validateCaptureText(raw)
  if (text === null) return { ok: false, message: 'Type something first.' }
  const main = mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents : null
  if (!main) return { ok: false, message: NOT_SIGNED_IN }
  return captureReplies.request((id) => main.send('capture:request', id, text))
}

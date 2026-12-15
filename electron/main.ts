import { hostname } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, ipcMain, net, protocol, shell } from 'electron'
import { GOOGLE_DESKTOP_CLIENT_ID, GOOGLE_DESKTOP_CLIENT_SECRET } from './generated/config'
import { googleSignIn } from './googleAuth'

const APP_ORIGIN = 'app://lockin/'
const CLOSE_TIMEOUT_MS = 3000
const devServerUrl = process.env.VITE_DEV_SERVER_URL

// A stable, secure, standard origin, so IndexedDB (Firestore's cache) and fetch work and the
// storage location never changes between versions. Must run before `ready`.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
])

let mainWindow: BrowserWindow | null = null

// One instance only: two owners of the IndexedDB cache would break persistentSingleTabManager
// (forceOwnership is only safe because of this lock).
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  })
  app.whenReady().then(() => {
    serveDist()
    registerIpc()
    createWindow()
  })
  app.on('window-all-closed', () => app.quit())
}

/** Serves dist/ at app://lockin/, never outside it. */
function serveDist(): void {
  const distDir = path.join(app.getAppPath(), 'dist')
  protocol.handle('app', async (request) => {
    const url = new URL(request.url)
    if (url.host !== 'lockin') return new Response('Not found', { status: 404 })
    const rel = decodeURIComponent(url.pathname)
    const file = path.normalize(path.join(distDir, rel === '/' ? 'index.html' : rel))
    const inside = path.relative(distDir, file)
    if (inside.startsWith('..') || path.isAbsolute(inside)) {
      return new Response('Forbidden', { status: 403 })
    }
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
}

function isAppUrl(url: string): boolean {
  if (url.startsWith(APP_ORIGIN)) return true
  return !!devServerUrl && url.startsWith(devServerUrl)
}

function openInBrowser(url: string): void {
  if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    title: 'LockIN',
    backgroundColor: '#111111',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  mainWindow = win

  // Links never open inside the app window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    openInBrowser(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    if (isAppUrl(url)) return
    event.preventDefault()
    openInBrowser(url)
  })

  // Close handshake: hold the close until the renderer has flushed pending edits into the local
  // Firestore queue (app:close-ready), or at most 3 s.
  let closeRequested = false
  win.on('close', (event) => {
    if (win.isDestroyed()) return
    event.preventDefault()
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
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
  })

  if (devServerUrl) void win.loadURL(devServerUrl)
  else void win.loadURL(`${APP_ORIGIN}index.html`)
}

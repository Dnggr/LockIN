// Sandboxed preload: it may only import 'electron' (no Node modules, no relative imports).
import { contextBridge, ipcRenderer } from 'electron'

/** Mirrors DesktopBridge in src/platform.ts. */
interface DesktopBridge {
  hostname: string
  googleSignIn(): Promise<{ idToken: string }>
  onBeforeClose(cb: () => Promise<void>): void
}

let beforeClose: (() => Promise<void>) | null = null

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
}

contextBridge.exposeInMainWorld('lockin', bridge)

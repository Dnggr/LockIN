// Sandboxed preload of the quick-capture window: only submit, hide and a show notification.
import { contextBridge, ipcRenderer } from 'electron'

type CaptureResult = { ok: true; where: 'note' | 'task'; label: string } | { ok: false; message: string }

let shown: (() => void) | null = null
ipcRenderer.on('capture:shown', () => shown?.())

contextBridge.exposeInMainWorld('capture', {
  submit: (text: string) => ipcRenderer.invoke('capture:submit', text) as Promise<CaptureResult>,
  hide: () => ipcRenderer.send('capture:hide'),
  onShow: (cb: () => void) => {
    shown = cb
  },
})

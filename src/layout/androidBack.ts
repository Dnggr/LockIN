import { App } from '@capacitor/app'
import { getPlatform } from '../platform'
import { OPEN_DIALOG_SELECTOR } from '../ui/shortcuts'

/** Closes the last open dialog or menu by sending it an Escape key, the same way a keyboard user would. Returns false when nothing is open. */
function closeOpenDialog(): boolean {
  const open = document.querySelectorAll(OPEN_DIALOG_SELECTOR)
  const top = open[open.length - 1]
  if (!top) return false
  top.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  return true
}

/**
 * Android system back: close an open dialog or menu first, then go back in history,
 * and otherwise minimize (never exit, so the app and unsaved text stay alive).
 * Does nothing outside Android.
 */
export function installAndroidBack(): void {
  if (getPlatform() !== 'android') return
  void App.addListener('backButton', ({ canGoBack }) => {
    if (closeOpenDialog()) return
    if (canGoBack) window.history.back()
    else void App.minimizeApp()
  })
}

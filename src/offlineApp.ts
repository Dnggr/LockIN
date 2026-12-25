import { getPlatform } from './platform'

/** Web only: keeps the app itself on the device (see scripts/offlinePlugin.ts). The installed apps already are. */
export function keepAppOffline(): void {
  if (!import.meta.env.PROD || getPlatform() !== 'web' || !('serviceWorker' in navigator)) return
  // The browser tests replace files under a running page; only the test for this turns it on.
  if (import.meta.env.MODE === 'e2e' && localStorage.getItem('lockin.e2e.sw') !== '1') return
  // The app works without it, so a refusal (private window, plain http) is no error.
  navigator.serviceWorker.register('sw.js').catch(() => {})
}

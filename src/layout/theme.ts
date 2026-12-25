import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core'

export type Theme = 'dark' | 'light' | 'system'

export const THEME_KEY = 'lockin.theme'
/** Fired by applyTheme so open views (Settings) can follow a change made elsewhere (the palette). */
export const THEME_EVENT = 'lockin:theme'
const THEMES: readonly Theme[] = ['dark', 'light', 'system']

export function getTheme(): Theme {
  const saved = localStorage.getItem(THEME_KEY)
  return THEMES.includes(saved as Theme) ? (saved as Theme) : 'dark'
}

const systemQuery = () =>
  typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null

function paint(t: Theme) {
  const dark = t === 'dark' || (t === 'system' && (systemQuery()?.matches ?? true))
  document.documentElement.classList.toggle('dark', dark)
  // Native scrollbars, checkboxes and date/time pickers follow this, not the class.
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0a0a0a' : '#ffffff')
  // The clock and battery sit on the page itself: they follow LockIN's theme, not the phone's.
  if (Capacitor.getPlatform() === 'android') {
    void SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {})
  }
}

/** Stores the choice and applies it. */
export function applyTheme(t: Theme): void {
  localStorage.setItem(THEME_KEY, t)
  paint(t)
  window.dispatchEvent(new Event(THEME_EVENT))
}

/** Re-reads the stored theme and paints it (another window may have changed it). */
export function repaintTheme(): void {
  paint(getTheme())
}

/** Applies the stored theme (dark by default) and follows the OS while it is `system`. */
export function initTheme(): () => void {
  paint(getTheme())
  const q = systemQuery()
  if (!q) return () => {}
  const onChange = () => {
    if (getTheme() === 'system') paint('system')
  }
  q.addEventListener('change', onChange)
  return () => q.removeEventListener('change', onChange)
}

/** Flips what is on screen: dark to light, light to dark (`system` flips to the opposite of what it shows now). */
export function toggleTheme(): void {
  applyTheme(document.documentElement.classList.contains('dark') ? 'light' : 'dark')
}

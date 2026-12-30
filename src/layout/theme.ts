import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core'
import { moves } from '../ui/motion'

export type Theme = 'dark' | 'light' | 'system' | 'midnight' | 'nord' | 'forest' | 'rose' | 'sepia'

export interface ThemeInfo {
  id: Exclude<Theme, 'system'>
  label: string
  dark: boolean
  /** For previews and what the page does not draw itself. The same values as in themes.css (a test compares them). */
  page: string
  bar: string
  text: string
  accent: string
}

export const THEMES: readonly ThemeInfo[] = [
  { id: 'dark', label: 'Dark', dark: true, page: '#0a0a0a', bar: '#171717', text: '#f5f5f5', accent: '#155dfc' },
  { id: 'light', label: 'Light', dark: false, page: '#ffffff', bar: '#f5f5f5', text: '#171717', accent: '#155dfc' },
  { id: 'midnight', label: 'Midnight', dark: true, page: '#000000', bar: '#0c0c0e', text: '#f4f4f6', accent: '#155dfc' },
  { id: 'nord', label: 'Nord', dark: true, page: '#2e3440', bar: '#343b49', text: '#eceff4', accent: '#456892' },
  { id: 'forest', label: 'Forest', dark: true, page: '#0f1612', bar: '#16201a', text: '#edf4ef', accent: '#15773a' },
  { id: 'rose', label: 'Rose', dark: true, page: '#191216', bar: '#231a1f', text: '#f6eff3', accent: '#be2d63' },
  { id: 'sepia', label: 'Sepia', dark: false, page: '#fbf5e6', bar: '#eee3ca', text: '#2b2318', accent: '#8f4511' },
]

export const THEME_KEY = 'lockin.theme'
/** The theme toggleTheme left, to come back to. */
const OTHER_KEY = 'lockin.theme.other'
/** Fired by applyTheme so open views (Settings) can follow a change made elsewhere (the palette). */
export const THEME_EVENT = 'lockin:theme'

const known = (t: string | null): t is Theme => t === 'system' || THEMES.some((x) => x.id === t)

export function getTheme(): Theme {
  const saved = localStorage.getItem(THEME_KEY)
  return known(saved) ? saved : 'dark'
}

const systemQuery = () =>
  typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null

function shown(t: Theme): ThemeInfo {
  const id = t === 'system' ? ((systemQuery()?.matches ?? true) ? 'dark' : 'light') : t
  return THEMES.find((x) => x.id === id)!
}

function paint(t: Theme) {
  const { id, dark, page, bar, text } = shown(t)
  const html = document.documentElement
  html.dataset.theme = id
  html.classList.toggle('dark', dark)
  // Native scrollbars, checkboxes and date/time pickers follow this, not the class.
  html.style.colorScheme = dark ? 'dark' : 'light'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', page)
  // The window's own buttons sit on the top bar.
  window.lockin?.setTitleBar?.(bar, text)
  // The clock and battery sit on the page itself: they follow LockIN's theme, not the phone's.
  if (Capacitor.getPlatform() === 'android') {
    void SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {})
  }
}

/** The last press: a theme chosen with it spreads from there. */
let press = { x: 0, y: 0, at: -Infinity }

/** The new colors spread over the page as a growing circle, where the browser can. */
function spread(change: () => void): void {
  if (!moves() || document.hidden || typeof document.startViewTransition !== 'function') return change()
  const [w, h] = [window.innerWidth, window.innerHeight]
  const { x, y } = performance.now() - press.at < 1000 ? press : { x: w / 2, y: h / 2 }
  const far = Math.hypot(Math.max(x, w - x), Math.max(y, h - y))
  const t = document.startViewTransition(change)
  // Rejected when the next change comes before this one is done: the colors are right all the same.
  t.ready.then(() => document.documentElement.animate(
    { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${far}px at ${x}px ${y}px)`] },
    { duration: 300, easing: 'ease-in-out', pseudoElement: '::view-transition-new(root)' },
  )).catch(() => {})
}

/** Stores the choice and applies it. */
export function applyTheme(t: Theme): void {
  localStorage.setItem(THEME_KEY, t)
  if (document.documentElement.dataset.theme === shown(t).id) paint(t)
  // Read again when it runs: the user may have picked another one by then.
  else spread(() => paint(getTheme()))
  window.dispatchEvent(new Event(THEME_EVENT))
}

/** Re-reads the stored theme and paints it (another window may have changed it). */
export function repaintTheme(): void {
  paint(getTheme())
}

/** Applies the stored theme (dark by default) and follows the OS while it is `system`. */
export function initTheme(): () => void {
  paint(getTheme())
  window.addEventListener('pointerdown', (e) => { press = { x: e.clientX, y: e.clientY, at: performance.now() } }, { capture: true, passive: true })
  const q = systemQuery()
  if (!q) return () => {}
  const onChange = () => {
    if (getTheme() === 'system') paint('system')
  }
  q.addEventListener('change', onChange)
  return () => q.removeEventListener('change', onChange)
}

/** Flips what is on screen between dark and light, and back to the theme it left (Nord to Light to Nord). */
export function toggleTheme(): void {
  const dark = document.documentElement.classList.contains('dark')
  const other = localStorage.getItem(OTHER_KEY)
  localStorage.setItem(OTHER_KEY, shown(getTheme()).id)
  applyTheme(known(other) && other !== 'system' && shown(other).dark !== dark ? other : dark ? 'light' : 'dark')
}

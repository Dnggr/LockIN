export type Motion = 'on' | 'reduced' | 'off'

export const MOTION_KEY = 'lockin.motion'
const MOTIONS: readonly Motion[] = ['on', 'reduced', 'off']

const reducedQuery = () =>
  typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null

/** The stored choice, else Reduced when the OS asks for less motion, else On. Device-local, like the theme. */
export function getMotion(): Motion {
  const saved = localStorage.getItem(MOTION_KEY)
  if (MOTIONS.includes(saved as Motion)) return saved as Motion
  return reducedQuery()?.matches ? 'reduced' : 'on'
}

export function applyMotion(m: Motion): void {
  document.documentElement.dataset.motion = m
}

/** Stores the choice and applies it. */
export function setMotion(m: Motion): void {
  localStorage.setItem(MOTION_KEY, m)
  applyMotion(m)
}

/** Applies the stored or default value before first paint. */
export function initMotion(): void {
  applyMotion(getMotion())
}

/** Full motion is on. Read at the moment something would move, so the setting works at once. */
export const moves = (): boolean => document.documentElement.dataset.motion === 'on'

import { moves } from './motion'

export const EFFECT_SOUND_KEY = 'lockin.effects.sound'
/** Off until turned on. Device-local, like the animations. */
export const effectSoundOn = (): boolean => localStorage.getItem(EFFECT_SOUND_KEY) === 'on'
export function setEffectSound(on: boolean): void {
  localStorage.setItem(EFFECT_SOUND_KEY, on ? 'on' : 'off')
}

/**
 * Something the user just finished. small: a burst at `at` and a tick; big: confetti too, and a chime.
 * `quiet`: something else already makes a sound. The drawing and sound code is loaded on first use.
 */
export function celebrate(moment: 'small' | 'big', at?: Element | null, quiet = false): void {
  const show = moves() && !document.hidden
  const sound = !quiet && effectSoundOn()
  if (!show && !sound) return
  // Now: the row may be gone when the code has loaded.
  const r = at?.getBoundingClientRect()
  void import('./effects').then((fx) => {
    if (show && r && r.width > 0) fx.burst(r.left + r.width / 2, r.top + r.height / 2)
    if (show && moment === 'big') fx.confetti()
    if (sound) fx.play(moment)
  }).catch((err: unknown) => console.error('Effect failed', err))
}

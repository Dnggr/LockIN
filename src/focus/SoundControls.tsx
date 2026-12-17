import { SOUND_LABELS, unlockSound, useSoundStore, type SoundKind } from './sounds'

const ICON_BTN =
  'relative rounded border border-neutral-300 p-1.5 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'

/**
 * The speaker in the focus bar. Mute lasts for this session only.
 * It is one size in every state (I5): the bar must not re-lay-out under a tap.
 */
export function MuteButton() {
  const muted = useSoundStore((s) => s.muted)
  const needsResume = useSoundStore((s) => s.needsResume)
  // After a reload the browser keeps audio suspended: the speaker carries a dot and one click resumes it.
  const label = needsResume ? 'Resume sound' : muted ? 'Unmute sound' : 'Mute sound'
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={needsResume ? undefined : muted}
      title={label}
      onClick={() => {
        unlockSound()
        if (!needsResume) useSoundStore.getState().toggleMute()
      }}
      className={ICON_BTN}
    >
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M11 5 6 9H3v6h3l5 4z" />
        {muted && !needsResume ? <path d="m16 9 5 6m0-6-5 6" /> : <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />}
      </svg>
      {needsResume && <span aria-hidden="true" className="absolute right-0.5 top-0.5 size-2 rounded-full bg-amber-500" />}
    </button>
  )
}

/** Sound, Volume and Chime for the Focus page. Always shown, so a sound can be chosen before starting. */
export function SoundControls() {
  const prefs = useSoundStore((s) => s.prefs)
  const set = useSoundStore.getState()
  return (
    <section aria-label="Sound" className="space-y-3 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
        <label className="flex items-center gap-2">
          <span>Sound</span>
          <select
            aria-label="Sound"
            value={prefs.sound}
            onChange={(e) => {
              unlockSound()
              set.setSound(e.target.value as SoundKind)
            }}
            className="rounded border border-neutral-300 bg-transparent px-2 py-1 dark:border-neutral-700 dark:bg-neutral-900"
          >
            {(Object.keys(SOUND_LABELS) as SoundKind[]).map((k) => (
              <option key={k} value={k}>{SOUND_LABELS[k]}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2">
          <span>Volume</span>
          <input
            type="range"
            aria-label="Volume"
            min={0}
            max={100}
            value={prefs.volume}
            onChange={(e) => set.setVolume(Number(e.target.value))}
            className="w-40 accent-blue-600"
          />
          <span className="w-8 text-right tabular-nums text-neutral-500">{prefs.volume}</span>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" aria-label="Chime" checked={prefs.chime} onChange={(e) => set.setChime(e.target.checked)} className="accent-blue-600" />
          <span>Chime</span>
        </label>
      </div>
    </section>
  )
}

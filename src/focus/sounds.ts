import { create } from 'zustand'
import type { StoreApi } from 'zustand'
import { isUp } from './timerModel'
import type { TimerStore } from './timerStore'

export type SoundKind = 'off' | 'white' | 'brown' | 'rain'
export interface SoundPrefs {
  sound: SoundKind
  volume: number
  chime: boolean
}

export const SOUND_KEY = 'lockin.focus.sound'
export const DEFAULT_PREFS: SoundPrefs = { sound: 'off', volume: 40, chime: true }
export const SOUND_LABELS: Record<SoundKind, string> = { off: 'Off', white: 'White noise', brown: 'Brown noise', rain: 'Rain' }
export const FADE_MS = 400

export function loadPrefs(storage: Storage): SoundPrefs {
  try {
    const raw = JSON.parse(storage.getItem(SOUND_KEY) ?? 'null') as Partial<SoundPrefs> | null
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_PREFS }
    const sound = raw.sound === 'white' || raw.sound === 'brown' || raw.sound === 'rain' || raw.sound === 'off' ? raw.sound : DEFAULT_PREFS.sound
    const volume = typeof raw.volume === 'number' && Number.isFinite(raw.volume) ? Math.min(100, Math.max(0, Math.round(raw.volume))) : DEFAULT_PREFS.volume
    const chime = typeof raw.chime === 'boolean' ? raw.chime : DEFAULT_PREFS.chime
    return { sound, volume, chime }
  } catch {
    return { ...DEFAULT_PREFS }
  }
}

function savePrefs(storage: Storage, p: SoundPrefs) {
  try {
    storage.setItem(SOUND_KEY, JSON.stringify(p))
  } catch (err) {
    console.error('Saving the sound settings failed', err)
  }
}

// Noise is loud next to a chime; keep the slider's top end comfortable.
const LEVEL = 0.5
const gainFor = (volume: number) => (Math.min(100, Math.max(0, volume)) / 100) * LEVEL

export type EngineState = 'none' | 'suspended' | 'running'

interface Session {
  kind: SoundKind
  nodes: AudioNode[]
  fade: GainNode
  droplets: ReturnType<typeof setTimeout> | null
  stopTimer: ReturnType<typeof setTimeout> | null
}

/** The Web Audio side. Every function is safe when AudioContext is missing (jsdom, old webviews). */
export function createSoundEngine(createContext: () => AudioContext | null = defaultContext) {
  let ctx: AudioContext | null = null
  let master: GainNode | null = null
  let volume = DEFAULT_PREFS.volume
  let session: Session | null = null
  const fading = new Set<Session>() // replaced by another sound, still fading out
  const buffers = new Map<'white' | 'brown', AudioBuffer>()
  const listeners = new Set<() => void>()
  const notify = () => listeners.forEach((l) => l())

  function ensure(): AudioContext | null {
    if (ctx) return ctx
    try {
      ctx = createContext()
    } catch {
      ctx = null
    }
    if (!ctx) return null
    ctx.onstatechange = () => {
      restartDroplets()
      notify()
    }
    master = ctx.createGain()
    master.gain.value = gainFor(volume)
    master.connect(ctx.destination)
    return ctx
  }

  function buffer(c: AudioContext, kind: 'white' | 'brown'): AudioBuffer {
    const cached = buffers.get(kind)
    if (cached) return cached
    const len = Math.floor(c.sampleRate * 4)
    const buf = c.createBuffer(1, len, c.sampleRate)
    const data = buf.getChannelData(0)
    let last = 0
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1
      if (kind === 'white') data[i] = w * 0.6
      else {
        last = (last + 0.02 * w) / 1.02
        data[i] = Math.max(-1, Math.min(1, last * 3.5))
      }
    }
    buffers.set(kind, buf)
    return buf
  }

  function drop(s: Session) {
    if (s.droplets !== null) clearTimeout(s.droplets)
    if (s.stopTimer !== null) clearTimeout(s.stopTimer)
    for (const n of s.nodes) {
      try {
        if ('stop' in n) (n as AudioScheduledSourceNode).stop()
      } catch { /* already stopped */ }
      try {
        n.disconnect()
      } catch { /* already disconnected */ }
    }
    try {
      s.fade.disconnect()
    } catch { /* ignore */ }
    if (session === s) session = null
    fading.delete(s)
  }

  function fadeOut(s: Session, ms: number) {
    if (s.stopTimer !== null || !ctx) return
    const t = ctx.currentTime
    s.fade.gain.cancelScheduledValues(t)
    s.fade.gain.setValueAtTime(s.fade.gain.value, t)
    s.fade.gain.linearRampToValueAtTime(0, t + ms / 1000)
    if (s.droplets !== null) clearTimeout(s.droplets)
    s.droplets = null
    s.stopTimer = setTimeout(() => drop(s), ms + 30)
  }

  /** Droplets only run while the context does; when it resumes, one fresh loop starts (never a burst). */
  function restartDroplets() {
    if (session && session.kind === 'rain' && session.stopTimer === null && session.droplets === null && ctx && ctx.state === 'running') plink(ctx, session)
  }

  function plink(c: AudioContext, s: Session) {
    if (s.droplets !== null || c.state !== 'running') return // suspended: nothing is scheduled until it resumes
    s.droplets = setTimeout(() => {
      s.droplets = null
      if (session !== s || !ctx || ctx.state !== 'running') return
      const t = c.currentTime
      const osc = c.createOscillator()
      const g = c.createGain()
      osc.type = 'sine'
      osc.frequency.value = 1200 + Math.random() * 2200
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(0.05 + Math.random() * 0.06, t + 0.004)
      g.gain.linearRampToValueAtTime(0, t + 0.07)
      osc.connect(g)
      g.connect(s.fade)
      osc.start(t)
      osc.stop(t + 0.1)
      osc.onended = () => {
        try { osc.disconnect(); g.disconnect() } catch { /* ignore */ }
      }
      plink(c, s)
    }, 150 + Math.random() * 450)
  }

  const api = {
    /** Call from a click or key press: creates the context if needed and resumes it. */
    unlock(): void {
      const c = ensure()
      if (c && c.state === 'suspended') {
        try {
          void Promise.resolve(c.resume()).then(notify, () => {})
        } catch { /* ignore */ }
      }
      notify()
    },
    state(): EngineState {
      if (!ctx) return 'none'
      return ctx.state === 'running' ? 'running' : 'suspended'
    },
    subscribe(l: () => void): () => void {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    setVolume(v: number): void {
      volume = v
      if (master && ctx) master.gain.setTargetAtTime(gainFor(v), ctx.currentTime, 0.03)
    },
    active(): SoundKind {
      return session && session.stopTimer === null ? session.kind : 'off'
    },
    /** Fades the sound in (or back in after a pause). Does nothing for `off`. */
    play(kind: SoundKind): void {
      if (kind === 'off') return api.stop()
      // No context yet means no click yet: creating one now would only log an autoplay warning.
      const c = ctx
      if (!c || !master) return
      if (session && session.kind !== kind) {
        // Crossfade: the old sound leaves over a short ramp while the new one fades in.
        fading.add(session)
        fadeOut(session, 150)
        session = null
      }
      if (session) {
        // Was fading out: bring it back.
        if (session.stopTimer === null) return
        clearTimeout(session.stopTimer)
        session.stopTimer = null
        const g = session.fade.gain
        const t = c.currentTime
        g.cancelScheduledValues(t)
        g.setValueAtTime(g.value, t)
        g.linearRampToValueAtTime(1, t + FADE_MS / 1000)
        if (session.kind === 'rain') plink(c, session)
        return
      }
      const fade = c.createGain()
      const src = c.createBufferSource()
      src.buffer = buffer(c, kind === 'brown' ? 'brown' : 'white')
      src.loop = true
      const nodes: AudioNode[] = [src]
      let tail: AudioNode = src
      if (kind === 'rain') {
        const band = c.createBiquadFilter()
        band.type = 'bandpass'
        band.frequency.value = 1400
        band.Q.value = 0.4
        const low = c.createBiquadFilter()
        low.type = 'lowpass'
        low.frequency.value = 6000
        src.connect(band)
        band.connect(low)
        nodes.push(band, low)
        tail = low
      }
      tail.connect(fade)
      fade.connect(master)
      const t = c.currentTime
      fade.gain.setValueAtTime(0, t)
      fade.gain.linearRampToValueAtTime(1, t + FADE_MS / 1000)
      src.start(t)
      const s: Session = { kind, nodes, fade, droplets: null, stopTimer: null }
      session = s
      if (kind === 'rain') plink(c, s)
    },
    /** Fades out, then stops and frees the sources. */
    stop(): void {
      if (session) fadeOut(session, FADE_MS)
    },
    /** Two soft sine notes. Only when the context is running (a suspended one would play it later, unasked). */
    chime(vol: number): void {
      if (!ctx || ctx.state !== 'running') return
      const c = ctx
      const t = c.currentTime
      const peak = Math.max(0.0001, (vol / 100) * 0.35)
      ;[880, 1320].forEach((hz, i) => {
        const osc = c.createOscillator()
        const g = c.createGain()
        const at = t + i * 0.2
        osc.type = 'sine'
        osc.frequency.value = hz
        g.gain.setValueAtTime(0, at)
        g.gain.linearRampToValueAtTime(peak, at + 0.02)
        g.gain.linearRampToValueAtTime(0, at + 0.9)
        osc.connect(g)
        g.connect(c.destination)
        osc.start(at)
        osc.stop(at + 1)
        osc.onended = () => {
          try { osc.disconnect(); g.disconnect() } catch { /* ignore */ }
        }
      })
    },
    /** Frees everything, including the context. */
    dispose(): void {
      if (session) drop(session)
      fading.forEach(drop)
      const c = ctx
      ctx = null
      master = null
      buffers.clear()
      if (c) {
        c.onstatechange = null
        try { void Promise.resolve(c.close()).catch(() => {}) } catch { /* ignore */ }
      }
      notify()
    },
  }
  return api
}
export type SoundEngine = ReturnType<typeof createSoundEngine>

function defaultContext(): AudioContext | null {
  const w = globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }
  const Ctor = w.AudioContext ?? w.webkitAudioContext
  return Ctor ? new Ctor() : null
}

export const soundEngine = createSoundEngine()

export interface SoundStore {
  prefs: SoundPrefs
  /** Session-only; never saved. */
  muted: boolean
  /** Sound is wanted right now but the browser has the audio suspended. */
  needsResume: boolean
  setSound(s: SoundKind): void
  setVolume(v: number): void
  setChime(on: boolean): void
  toggleMute(): void
}

export function createSoundStore(storage: Storage) {
  return create<SoundStore>()((set, get) => {
    const patch = (p: Partial<SoundPrefs>) => {
      const prefs = { ...get().prefs, ...p }
      savePrefs(storage, prefs)
      set({ prefs })
    }
    return {
      prefs: loadPrefs(storage),
      muted: false,
      needsResume: false,
      setSound: (sound) => patch({ sound }),
      setVolume: (volume) => patch({ volume: Math.min(100, Math.max(0, Math.round(volume))) }),
      setChime: (chime) => patch({ chime }),
      toggleMute: () => set({ muted: !get().muted }),
    }
  })
}

export const useSoundStore = createSoundStore(localStorage)

/** Call from a click handler (Start, Resume, the sound select): browsers only start audio after one. */
export function unlockSound(): void {
  soundEngine.unlock()
}

/**
 * Keeps the audio in step with the timer: noise only while a focus period runs, a chime when a period
 * ends. Returns a function that stops everything (logout, unmount).
 */
export function startFocusSound(
  timer: StoreApi<TimerStore>,
  sound: StoreApi<SoundStore>,
  engine: SoundEngine = soundEngine,
): () => void {
  let seenEnd = timer.getState().endSeq
  const sync = () => {
    const { timer: t, now } = timer.getState()
    const { prefs, muted } = sound.getState()
    engine.setVolume(prefs.volume)
    const want = !!t && t.kind !== 'break' && t.runningSince !== null && !isUp(t, Math.max(now, t.runningSince)) && prefs.sound !== 'off' && !muted
    if (want) engine.play(prefs.sound)
    else engine.stop()
    // Also for chime-only users: the chime stays silent until a click.
    const needsResume = !!t && !muted && (prefs.sound !== 'off' || prefs.chime) && engine.state() !== 'running'
    if (sound.getState().needsResume !== needsResume) sound.setState({ needsResume })
  }
  const onTimer = () => {
    const end = timer.getState().endSeq
    if (end !== seenEnd) {
      seenEnd = end
      const { prefs, muted } = sound.getState()
      if (prefs.chime && !muted) engine.chime(prefs.volume)
    }
    sync()
  }
  const offs = [timer.subscribe(onTimer), sound.subscribe(sync), engine.subscribe(sync)]
  // The first click or key press anywhere is a gesture: it lets a sound resume after a reload.
  // A click, not a pointerdown (I5): resuming on pointerdown re-laid the bar out under the finger and the tap was lost.
  const gesture = () => {
    const { prefs } = sound.getState()
    if (timer.getState().timer && (prefs.sound !== 'off' || prefs.chime) && engine.state() !== 'running') engine.unlock()
  }
  document.addEventListener('click', gesture, true)
  document.addEventListener('keydown', gesture, true)
  sync()
  return () => {
    offs.forEach((o) => o())
    document.removeEventListener('click', gesture, true)
    document.removeEventListener('keydown', gesture, true)
    engine.dispose()
    sound.setState({ needsResume: false })
  }
}

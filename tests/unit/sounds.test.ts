import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ uid: 'u1' as string | null }))
vi.mock('../../src/focus/focusRepo', () => ({ recordSession: vi.fn() }))
vi.mock('../../src/tasks/tasksRepo', () => ({ setTaskDone: vi.fn() }))
vi.mock('../../src/tasks/tasksStore', () => ({
  useTasksStore: { getState: () => ({ tasks: [], uid: mocks.uid, ctx: () => ({}) }) },
}))

import { createTimerStore } from '../../src/focus/timerStore'
import { createSoundEngine, createSoundStore, loadPrefs, SOUND_KEY, startFocusSound } from '../../src/focus/sounds'
import type { Task } from '../../src/tasks/taskModel'
import { FakeAudioContext } from './fakeAudio'

class MemStorage implements Storage {
  m = new Map<string, string>()
  get length() { return this.m.size }
  clear() { this.m.clear() }
  getItem(k: string) { return this.m.get(k) ?? null }
  key(i: number) { return [...this.m.keys()][i] ?? null }
  removeItem(k: string) { this.m.delete(k) }
  setItem(k: string, v: string) { this.m.set(k, v) }
}

const MIN = 60_000
const task = { id: 't1', title: 'Write', limitMin: 5, estimateMin: 30, status: 'open', deletedAt: null } as Task

function setup(sound: 'off' | 'white' | 'brown' | 'rain' = 'white', gesture = true) {
  const storage = new MemStorage()
  storage.setItem(SOUND_KEY, JSON.stringify({ sound, volume: 40, chime: true }))
  const timer = createTimerStore(new MemStorage())
  const store = createSoundStore(storage)
  const engine = createSoundEngine(() => new FakeAudioContext() as unknown as AudioContext)
  const stop = startFocusSound(timer, store, engine)
  if (gesture) engine.unlock() // the Start click
  const ctx = () => FakeAudioContext.last!
  return { storage, timer, store, engine, stop, ctx }
}
const sources = (c: FakeAudioContext) => c.of('source')
const live = (c: FakeAudioContext) => sources(c).filter((s) => s.rec.stopped.length === 0)
const tickSecs = (timer: ReturnType<typeof createTimerStore>, n: number) => {
  for (let i = 0; i < n; i++) {
    vi.advanceTimersByTime(1000)
  }
  void timer
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(1_000_000)
  mocks.uid = 'u1'
  FakeAudioContext.initial = 'running'
  FakeAudioContext.last = null
})
afterEach(() => vi.useRealTimers())

describe('prefs', () => {
  it('defaults and tolerates junk', () => {
    const s = new MemStorage()
    expect(loadPrefs(s)).toEqual({ sound: 'off', volume: 40, chime: true })
    for (const junk of ['{nope', 'null', '5', '{"sound":"cafe","volume":"x","chime":3}', '{"sound":"rain","volume":900}']) {
      s.setItem(SOUND_KEY, junk)
      const p = loadPrefs(s)
      expect(['off', 'rain']).toContain(p.sound)
      expect(p.volume).toBeGreaterThanOrEqual(0)
      expect(p.volume).toBeLessThanOrEqual(100)
      expect(typeof p.chime).toBe('boolean')
    }
  })

  it('persists changes', () => {
    const { store, storage } = setup('off')
    store.getState().setSound('rain')
    store.getState().setVolume(70)
    store.getState().setChime(false)
    expect(JSON.parse(storage.getItem(SOUND_KEY)!)).toEqual({ sound: 'rain', volume: 70, chime: false })
  })

  it('mute is not persisted', () => {
    const { store, storage } = setup()
    store.getState().toggleMute()
    expect(store.getState().muted).toBe(true)
    expect(storage.getItem(SOUND_KEY)).not.toContain('mute')
    expect(createSoundStore(storage).getState().muted).toBe(false)
  })
})

describe('focus sound', () => {
  it('plays during a focus period with a 400 ms fade in', () => {
    const { timer, ctx } = setup()
    timer.getState().startPomodoro()
    expect(live(ctx())).toHaveLength(1)
    const fade = ctx().of('gain').find((g) => g.rec.ramps.length)!
    expect(fade.rec.ramps[0]).toEqual([1, 0.4])
    expect(sources(ctx())[0].loop).toBe(true)
    expect(sources(ctx())[0].rec.started).toHaveLength(1)
  })

  it('does not play when the sound is off', () => {
    const { timer } = setup('off')
    timer.getState().startPomodoro()
    expect(FakeAudioContext.last?.of('source') ?? []).toHaveLength(0)
  })

  it('does not play during a break and fades out when the work block ends', () => {
    const { timer, ctx } = setup()
    timer.getState().startPomodoro()
    vi.advanceTimersByTime(25 * MIN + 1000)
    expect(timer.getState().timer?.kind).toBe('break')
    vi.advanceTimersByTime(500)
    expect(live(ctx())).toHaveLength(0)
  })

  it('fades out then stops on pause, and fades back in on resume', () => {
    const { timer, ctx } = setup()
    timer.getState().startPomodoro()
    timer.getState().pause()
    const fade = ctx().of('gain').find((g) => g.rec.ramps.length)!
    expect(fade.rec.ramps.at(-1)).toEqual([0, 0.4])
    expect(live(ctx())).toHaveLength(1)
    vi.advanceTimersByTime(430)
    expect(live(ctx())).toHaveLength(0)
    timer.getState().resume()
    expect(live(ctx())).toHaveLength(1)
  })

  it('a quick resume mid-fade reuses the source', () => {
    const { timer, ctx } = setup()
    timer.getState().startPomodoro()
    timer.getState().pause()
    vi.advanceTimersByTime(100)
    timer.getState().resume()
    vi.advanceTimersByTime(1000)
    expect(sources(ctx())).toHaveLength(1)
    expect(live(ctx())).toHaveLength(1)
  })

  it('stops and frees nodes on Stop', () => {
    const { timer, ctx } = setup()
    timer.getState().startPomodoro()
    timer.getState().finish('stop')
    vi.advanceTimersByTime(430)
    expect(live(ctx())).toHaveLength(0)
    expect(sources(ctx())[0].rec.disconnected).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('changing the sound swaps the source; volume applies live', () => {
    const { timer, store, ctx } = setup()
    timer.getState().startPomodoro()
    store.getState().setSound('brown')
    vi.advanceTimersByTime(200)
    expect(live(ctx())).toHaveLength(1)
    expect(sources(ctx())).toHaveLength(2)
    const master = ctx().of('gain')[0]
    store.getState().setVolume(100)
    const high = master.gain.value
    store.getState().setVolume(10)
    expect(master.gain.value).toBeLessThan(high)
    store.getState().setVolume(0)
    expect(master.gain.value).toBe(0)
  })

  it('rain adds filters and droplets, and leaks no timers once stopped', () => {
    const { timer, ctx } = setup('rain')
    timer.getState().startPomodoro()
    expect(ctx().of('filter').length).toBeGreaterThanOrEqual(2)
    vi.advanceTimersByTime(3000)
    expect(ctx().of('osc').length).toBeGreaterThan(0)
    timer.getState().finish('stop')
    vi.advanceTimersByTime(430)
    const before = ctx().of('osc').length
    vi.advanceTimersByTime(5000)
    expect(ctx().of('osc').length).toBe(before)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('mute silences the noise; unmute brings it back', () => {
    const { timer, store, ctx } = setup()
    timer.getState().startPomodoro()
    store.getState().toggleMute()
    vi.advanceTimersByTime(430)
    expect(live(ctx())).toHaveLength(0)
    store.getState().toggleMute()
    expect(live(ctx())).toHaveLength(1)
  })

  it('stop function disposes the context and timers', () => {
    const { timer, stop, ctx } = setup('rain')
    timer.getState().startPomodoro()
    const c = ctx()
    stop()
    expect(c.closed).toBe(true)
    expect(live(c)).toHaveLength(0)
    expect(vi.getTimerCount()).toBeLessThanOrEqual(1) // the timer store's own 1 s tick
  })
})

describe('fix round 1', () => {
  it('a quick pause then resume keeps the rain droplets going', () => {
    const { timer, ctx } = setup('rain')
    timer.getState().startPomodoro()
    timer.getState().pause()
    vi.advanceTimersByTime(100)
    timer.getState().resume()
    const before = ctx().of('osc').length
    vi.advanceTimersByTime(4000)
    expect(ctx().of('osc').length).toBeGreaterThan(before)
  })

  it('rain droplets stop being scheduled while the context is suspended, and restart once on resume', () => {
    const { timer, ctx } = setup('rain')
    timer.getState().startPomodoro()
    vi.advanceTimersByTime(2000)
    const c = ctx()
    c.state = 'suspended'
    c.onstatechange?.()
    vi.advanceTimersByTime(1000) // a timer already pending may fire once
    const oscs = c.of('osc').length
    const schedule = vi.spyOn(globalThis, 'setTimeout')
    vi.advanceTimersByTime(10_000)
    expect(schedule).not.toHaveBeenCalled()
    expect(c.of('osc').length).toBe(oscs)
    c.state = 'running'
    c.onstatechange?.()
    c.onstatechange?.() // a second event must not start a second loop
    vi.advanceTimersByTime(10_000)
    const gained = c.of('osc').length - oscs
    expect(gained).toBeGreaterThan(5)
    expect(gained).toBeLessThan(40) // one loop (~one per 0.4 s), not two
    schedule.mockRestore()
  })

  it('switching sound crossfades: old fades over ~150 ms, then is freed; new fades in', () => {
    const { timer, store, ctx } = setup('white')
    timer.getState().startPomodoro()
    store.getState().setSound('brown')
    const [oldSrc, newSrc] = sources(ctx())
    expect(oldSrc.rec.stopped).toHaveLength(0)
    const fades = ctx().of('gain').filter((g) => g.rec.ramps.length)
    expect(fades[0].rec.ramps.at(-1)).toEqual([0, 0.15])
    expect(fades[1].rec.ramps[0]).toEqual([1, 0.4])
    vi.advanceTimersByTime(200)
    expect(oldSrc.rec.stopped).toHaveLength(1)
    expect(newSrc.rec.stopped).toHaveLength(0)
  })

  it('a fade-out frees after the fade plus a margin, and nothing leaks', () => {
    const { timer, ctx } = setup('white')
    timer.getState().startPomodoro()
    timer.getState().finish('stop')
    vi.advanceTimersByTime(400)
    expect(sources(ctx())[0].rec.stopped).toHaveLength(0)
    vi.advanceTimersByTime(30)
    expect(sources(ctx())[0].rec.stopped).toHaveLength(1)
  })

  it('volume changes are smoothed with setTargetAtTime', () => {
    const { timer, store, ctx } = setup('white')
    timer.getState().startPomodoro()
    store.getState().setVolume(80)
    expect(ctx().of('gain')[0].gain.targets.at(-1)![2]).toBe(0.03)
  })

  it('chime-only users are asked to resume after a reload', () => {
    FakeAudioContext.initial = 'suspended'
    const { timer, store } = setup('off', false)
    timer.getState().startPomodoro()
    expect(store.getState().needsResume).toBe(true)
    store.getState().setChime(false)
    expect(store.getState().needsResume).toBe(false)
  })

  it('a period that ended less than 90 s before the app woke still chimes once', () => {
    const storage = new MemStorage()
    createTimerStore(storage).getState().startTask(task)
    vi.setSystemTime(1_000_000 + 5 * MIN + 60_000)
    const reloaded = createTimerStore(storage)
    const engine = createSoundEngine(() => new FakeAudioContext() as unknown as AudioContext)
    startFocusSound(reloaded, createSoundStore(new MemStorage()), engine)
    engine.unlock()
    vi.advanceTimersByTime(3000)
    expect(FakeAudioContext.last!.of('osc').filter((o) => o.frequency.value === 880)).toHaveLength(1)
  })
})

describe('chime', () => {
  const notes = (c: FakeAudioContext) => c.of('osc').filter((o) => o.frequency.value === 880 || o.frequency.value === 1320)

  it('rings two notes once when a task timer reaches its limit', () => {
    const { timer, ctx } = setup('off')
    timer.getState().startTask(task)
    tickSecs(timer, 5 * 60 - 1)
    expect(FakeAudioContext.last?.of('osc') ?? []).toHaveLength(0)
    tickSecs(timer, 1)
    const n = notes(ctx())
    expect(n.map((o) => o.frequency.value)).toEqual([880, 1320])
    expect(n[0].type).toBe('sine')
    tickSecs(timer, 30)
    expect(notes(ctx())).toHaveLength(2)
  })

  it('rings at the end of the work block and again at the end of the break', () => {
    const { timer, ctx } = setup('off')
    timer.getState().startPomodoro()
    tickSecs(timer, 25 * 60)
    expect(notes(ctx())).toHaveLength(2)
    tickSecs(timer, 5 * 60)
    expect(timer.getState().timer).toBeNull()
    expect(notes(ctx())).toHaveLength(4)
  })

  it('does not ring on Stop, when Chime is off, or when muted', () => {
    const a = setup('off')
    a.timer.getState().startPomodoro()
    a.timer.getState().finish('stop')
    expect(notes(a.ctx())).toHaveLength(0)
    a.stop()

    const b = setup('off')
    b.store.getState().setChime(false)
    b.timer.getState().startPomodoro()
    tickSecs(b.timer, 25 * 60)
    expect(notes(b.ctx())).toHaveLength(0)
    b.stop()

    const c = setup('off')
    c.timer.getState().startPomodoro()
    c.store.getState().toggleMute()
    tickSecs(c.timer, 25 * 60)
    expect(notes(c.ctx())).toHaveLength(0)
  })

  it('does not ring for a period that was already over when the app loaded', () => {
    const storage = new MemStorage()
    const first = createTimerStore(storage)
    first.getState().startTask(task)
    vi.setSystemTime(1_000_000 + 20 * MIN)
    const reloaded = createTimerStore(storage)
    const store = createSoundStore(new MemStorage())
    const engine = createSoundEngine(() => new FakeAudioContext() as unknown as AudioContext)
    startFocusSound(reloaded, store, engine)
    engine.unlock()
    vi.advanceTimersByTime(5000)
    expect(FakeAudioContext.last!.of('osc')).toHaveLength(0)
  })
})

describe('autoplay', () => {
  it('a suspended context asks for a click, then plays after it', async () => {
    FakeAudioContext.initial = 'suspended'
    const { timer, store, engine, ctx } = setup('white', false)
    timer.getState().startPomodoro()
    expect(store.getState().needsResume).toBe(true)
    engine.unlock()
    await Promise.resolve()
    expect(ctx().resumed).toBe(1)
    expect(store.getState().needsResume).toBe(false)
  })

  it('a click anywhere resumes it', () => {
    FakeAudioContext.initial = 'suspended'
    const { timer, ctx } = setup('white', false)
    timer.getState().startPomodoro()
    expect(FakeAudioContext.last).toBeNull()
    // I5: a pointerdown must not resume (the bar re-laid out under the finger and the tap was lost).
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(FakeAudioContext.last?.resumed ?? 0).toBe(0)
    document.body.dispatchEvent(new Event('click', { bubbles: true }))
    expect(ctx().resumed).toBe(1)
  })

  it('never throws without AudioContext', () => {
    const timer = createTimerStore(new MemStorage())
    const store = createSoundStore(new MemStorage())
    store.getState().setSound('rain')
    const engine = createSoundEngine(() => null)
    const stop = startFocusSound(timer, store, engine)
    expect(() => {
      engine.unlock()
      timer.getState().startPomodoro()
      tickSecs(timer, 25 * 60)
      stop()
    }).not.toThrow()
  })
})

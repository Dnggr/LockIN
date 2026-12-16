/** A recording stand-in for AudioContext: node creation, ramps, start and stop. */
export interface Rec { kind: string; started: number[]; stopped: number[]; ramps: [number, number][]; connected: unknown[]; disconnected: boolean; props: Record<string, unknown> }

class Param {
  value = 0
  ramps: [number, number][] = []
  sets: [number, number][] = []
  owner: Rec
  constructor(owner: Rec) {
    this.owner = owner
  }
  setValueAtTime(v: number, t: number) { this.sets.push([v, t]); this.value = v; return this }
  linearRampToValueAtTime(v: number, t: number) { this.ramps.push([v, t]); this.owner.ramps.push([v, t]); return this }
  targets: [number, number, number][] = []
  setTargetAtTime(v: number, t: number, k: number) { this.targets.push([v, t, k]); this.value = v; return this }
  cancelScheduledValues() { return this }
}

function node(kind: string, ctx: FakeAudioContext, extra: Record<string, unknown> = {}) {
  const rec: Rec = { kind, started: [], stopped: [], ramps: [], connected: [], disconnected: false, props: {} }
  const n: Record<string, unknown> = {
    rec,
    connect(to: unknown) { rec.connected.push(to); return to },
    disconnect() { rec.disconnected = true },
    start(t = 0) { rec.started.push(t) },
    stop(t = 0) { rec.stopped.push(t) },
    ...extra,
  }
  ctx.nodes.push(n)
  return n
}

export class FakeAudioContext {
  static last: FakeAudioContext | null = null
  static initial: 'running' | 'suspended' = 'running'
  state: 'running' | 'suspended' | 'closed' = FakeAudioContext.initial
  currentTime = 0
  sampleRate = 8000
  destination = { dest: true }
  nodes: Record<string, any>[] = []
  onstatechange: (() => void) | null = null
  resumed = 0
  closed = false
  constructor() { FakeAudioContext.last = this }
  of(kind: string) { return this.nodes.filter((n) => n.rec.kind === kind) }
  createGain() {
    const n = node('gain', this)
    n.gain = new Param(n.rec as Rec)
    return n
  }
  createBiquadFilter() {
    const n = node('filter', this, { type: '' })
    n.frequency = new Param(n.rec as Rec)
    n.Q = new Param(n.rec as Rec)
    return n
  }
  createOscillator() {
    const n = node('osc', this, { type: '', onended: null })
    n.frequency = new Param(n.rec as Rec)
    return n
  }
  createBufferSource() { return node('source', this, { buffer: null, loop: false }) }
  createBuffer(_c: number, length: number) {
    const data = new Float32Array(length)
    return { length, getChannelData: () => data }
  }
  resume() {
    this.resumed++
    this.state = 'running'
    this.onstatechange?.()
    return Promise.resolve()
  }
  close() { this.closed = true; this.state = 'closed'; return Promise.resolve() }
}

/** Confetti and sounds, loaded by celebrate.ts on first use. */
interface Bit { x: number; y: number; vx: number; vy: number; size: number; color: string; turn: number; spin: number; born: number; life: number; fall: number }

const COLORS = ['#3b82f6', '#22c55e', '#eab308', '#ef4444', '#a855f7', '#06b6d4', '#f97316']
const pick = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]
const between = (a: number, b: number) => a + Math.random() * (b - a)

let bits: Bit[] = []
let canvas: HTMLCanvasElement | null = null

function clear(): void {
  bits = []
  canvas?.remove()
  canvas = null
}

function run(): void {
  if (canvas) return
  const el = document.createElement('canvas')
  const c = el.getContext('2d')
  if (!c) return clear()
  canvas = el
  el.dataset.effects = ''
  el.setAttribute('aria-hidden', 'true')
  el.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:70'
  const scale = Math.min(window.devicePixelRatio || 1, 2)
  el.width = window.innerWidth * scale
  el.height = window.innerHeight * scale
  document.body.append(el)
  let last = performance.now()
  const frame = (now: number) => {
    if (canvas !== el) return
    const dt = Math.min(now - last, 50) / 1000
    last = now
    bits = bits.filter((b) => now - b.born < b.life)
    if (bits.length === 0 || document.documentElement.dataset.motion !== 'on') return clear()
    c.setTransform(scale, 0, 0, scale, 0, 0)
    c.clearRect(0, 0, window.innerWidth, window.innerHeight)
    for (const b of bits) {
      b.vy += b.fall * dt
      b.vx *= 1 - 1.5 * dt
      b.x += b.vx * dt
      b.y += b.vy * dt
      b.turn += b.spin * dt
      const age = (now - b.born) / b.life
      c.save()
      c.globalAlpha = age < 0.6 ? 1 : Math.max(0, (1 - age) / 0.4)
      c.translate(b.x, b.y)
      c.rotate(b.turn)
      c.fillStyle = b.color
      // Paper that turns in the air: its height swings.
      c.fillRect(-b.size / 2, (-b.size / 3) * Math.cos(b.turn * 2), b.size, ((2 * b.size) / 3) * Math.cos(b.turn * 2))
      c.restore()
    }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

/** A few sparks from a ticked box. */
export function burst(x: number, y: number): void {
  const born = performance.now()
  for (let i = 0; i < 14; i++) {
    const angle = (i / 14) * Math.PI * 2 + between(-0.2, 0.2)
    const speed = between(70, 170)
    bits.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, size: between(4, 7), color: pick(COLORS), turn: between(0, 6), spin: between(-8, 8), born, life: between(320, 480), fall: 200 })
  }
  run()
}

/** From both lower corners, up and over the page. */
export function confetti(): void {
  const born = performance.now()
  const [w, h] = [window.innerWidth, window.innerHeight]
  for (let i = 0; i < 120; i++) {
    const left = i % 2 === 0
    bits.push({
      x: left ? 0 : w, y: h * 0.8, vx: (left ? 1 : -1) * between(0.15, 1.3) * Math.min(w, 1100), vy: -between(0.7, 1.5) * h,
      size: between(7, 12), color: pick(COLORS), turn: between(0, 6), spin: between(-9, 9), born, life: between(1100, 1600), fall: h * 1.9,
    })
  }
  run()
}

let audio: AudioContext | null = null
const NOTES = { small: [[1175, 0]], big: [[659, 0], [784, 0.09], [1047, 0.18]] } as const

export function play(moment: 'small' | 'big'): void {
  if (typeof AudioContext !== 'function') return
  audio ??= new AudioContext()
  const c = audio
  void c.resume().then(() => {
    for (const [hz, wait] of NOTES[moment]) {
      const osc = c.createOscillator()
      const gain = c.createGain()
      const at = c.currentTime + wait
      const length = moment === 'small' ? 0.12 : 0.5
      osc.frequency.value = hz
      gain.gain.setValueAtTime(0, at)
      gain.gain.linearRampToValueAtTime(0.09, at + 0.008)
      gain.gain.exponentialRampToValueAtTime(0.0001, at + length)
      osc.connect(gain).connect(c.destination)
      osc.start(at)
      osc.stop(at + length)
      osc.onended = () => gain.disconnect()
    }
  }).catch(() => {})
}

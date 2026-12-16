// Pure helpers for the quick-capture window (no Electron import, so they are unit-tested).

export const CAPTURE_MAX_CHARS = 500
export const CAPTURE_WIDTH = 520
export const CAPTURE_HEIGHT = 120
export const CAPTURE_REPLY_TIMEOUT_MS = 4000
export const NOT_READY = 'LockIN is not ready. Try again.'
export const NOT_SIGNED_IN = 'Log in to LockIN first.'

/** Mirrors CaptureResult in src/platform.ts. */
export type CaptureResult = { ok: true; where: 'note' | 'task'; label: string } | { ok: false; message: string }

/** The trimmed text capped at 500 characters, or null when it is not a non-empty string. */
export function validateCaptureText(x: unknown): string | null {
  if (typeof x !== 'string') return null
  const t = x.trim().slice(0, CAPTURE_MAX_CHARS).trim()
  return t === '' ? null : t
}

/** True only for the exact expected sender (never when that window does not exist). */
export function isSender<T>(sender: T, expected: T | null | undefined): boolean {
  return expected != null && sender === expected
}

export function isCaptureResult(x: unknown): x is CaptureResult {
  const r = x as CaptureResult | null
  if (typeof r !== 'object' || r === null) return false
  if (r.ok === true) return (r.where === 'note' || r.where === 'task') && typeof r.label === 'string'
  return r.ok === false && typeof r.message === 'string'
}

interface Rect { x: number; y: number; width: number; height: number }

/** Top-left for a window of the given size centred in a display's work area. */
export function centerIn(area: Rect, width = CAPTURE_WIDTH, height = CAPTURE_HEIGHT): { x: number; y: number } {
  return {
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + (area.height - height) / 2),
  }
}

/** Requests sent to the main window, each answered once by id or by the timeout. */
export class PendingReplies {
  private next = 1
  private waiting = new Map<number, (r: CaptureResult) => void>()

  private timeoutMs: number

  constructor(timeoutMs = CAPTURE_REPLY_TIMEOUT_MS) {
    this.timeoutMs = timeoutMs
  }

  /** `send` delivers the id to the renderer; resolves with its reply or a not-ready result. */
  request(send: (id: number) => void): Promise<CaptureResult> {
    const id = this.next++
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id)
        resolve({ ok: false, message: NOT_READY })
      }, this.timeoutMs)
      this.waiting.set(id, (r) => {
        clearTimeout(timer)
        resolve(r)
      })
      try {
        send(id)
      } catch {
        this.reply(id, { ok: false, message: NOT_READY })
      }
    })
  }

  /** Ignores unknown ids and malformed results (a late reply after the timeout is dropped). */
  reply(id: unknown, result: unknown): void {
    if (typeof id !== 'number') return
    const done = this.waiting.get(id)
    if (!done) return
    this.waiting.delete(id)
    done(isCaptureResult(result) ? result : { ok: false, message: NOT_READY })
  }
}

/** Blurs within this long of showing are the window manager settling focus. */
export const BLUR_GRACE_MS = 250

export function shouldHideOnBlur(now: number, lastPresentAt: number): boolean {
  return now - lastPresentAt >= BLUR_GRACE_MS
}

/** The shortcut hides only a window that is visible and focused; otherwise it (re)presents it. */
export function toggleAction(visible: boolean, focused: boolean): 'hide' | 'present' {
  return visible && focused ? 'hide' : 'present'
}

/** Adds a feature to a comma-separated enable-features value without dropping or duplicating. */
export function mergeFeatures(existing: string, feature: string): string {
  const list = existing.split(',').map((f) => f.trim()).filter(Boolean)
  if (!list.includes(feature)) list.push(feature)
  return list.join(',')
}

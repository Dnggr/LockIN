// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { centerIn, mergeFeatures, shouldHideOnBlur, toggleAction, isCaptureResult, isSender, PendingReplies, validateCaptureText } from '../../electron/captureLogic'

describe('validateCaptureText', () => {
  it('trims and caps at 500', () => {
    expect(validateCaptureText('  hi  ')).toBe('hi')
    expect(validateCaptureText('x'.repeat(900))).toBe('x'.repeat(500))
  })
  it('rejects empty and non-strings', () => {
    for (const bad of ['', '   ', 5, null, undefined, {}, ['a']]) expect(validateCaptureText(bad)).toBeNull()
  })
})

describe('isSender', () => {
  it('matches only the exact object, and never null', () => {
    const a = {}
    expect(isSender(a, a)).toBe(true)
    expect(isSender(a, {})).toBe(false)
    expect(isSender(a, null)).toBe(false)
    expect(isSender(undefined, undefined)).toBe(false)
  })
})

describe('centerIn', () => {
  it('centres in the work area of any display, offset or not', () => {
    expect(centerIn({ x: 0, y: 0, width: 1920, height: 1080 })).toEqual({ x: 700, y: 480 })
    expect(centerIn({ x: 1920, y: 30, width: 2560, height: 1370 })).toEqual({ x: 1920 + 1020, y: 30 + 625 })
    expect(centerIn({ x: -1280, y: 0, width: 1280, height: 1024 })).toEqual({ x: -1280 + 380, y: 452 })
  })
})

describe('isCaptureResult', () => {
  it('accepts the two shapes only', () => {
    expect(isCaptureResult({ ok: true, where: 'note', label: 'x' })).toBe(true)
    expect(isCaptureResult({ ok: false, message: 'x' })).toBe(true)
    expect(isCaptureResult({ ok: true, where: 'other', label: 'x' })).toBe(false)
    expect(isCaptureResult({ ok: true })).toBe(false)
    expect(isCaptureResult(null)).toBe(false)
  })
})

describe('PendingReplies', () => {
  afterEach(() => vi.useRealTimers())

  it('resolves with the reply for its id', async () => {
    const p = new PendingReplies()
    let id = 0
    const r = p.request((i) => { id = i })
    p.reply(id, { ok: true, where: 'task', label: 'x' })
    expect(await r).toEqual({ ok: true, where: 'task', label: 'x' })
  })
  it('times out with the not-ready message, and drops a late reply', async () => {
    vi.useFakeTimers()
    const p = new PendingReplies(4000)
    let id = 0
    const r = p.request((i) => { id = i })
    await vi.advanceTimersByTimeAsync(4000)
    expect(await r).toEqual({ ok: false, message: 'LockIN is not ready. Try again.' })
    p.reply(id, { ok: true, where: 'note', label: 'x' }) // no throw
  })
  it('ignores unknown ids and treats a malformed reply as not ready', async () => {
    const p = new PendingReplies()
    let id = 0
    const r = p.request((i) => { id = i })
    p.reply(id + 99, { ok: true, where: 'note', label: 'x' })
    p.reply('1', {})
    p.reply(id, 'garbage')
    expect(await r).toMatchObject({ ok: false })
  })
  it('answers not ready when sending throws', async () => {
    const p = new PendingReplies()
    expect(await p.request(() => { throw new Error('destroyed') })).toEqual({ ok: false, message: 'LockIN is not ready. Try again.' })
  })
})

describe('focus helpers', () => {
  it('ignores a blur right after presenting', () => {
    expect(shouldHideOnBlur(1100, 1000)).toBe(false)
    expect(shouldHideOnBlur(1250, 1000)).toBe(true)
  })
  it('hides only when visible and focused', () => {
    expect(toggleAction(true, true)).toBe('hide')
    expect(toggleAction(true, false)).toBe('present')
    expect(toggleAction(false, false)).toBe('present')
  })
  it('merges enable-features', () => {
    expect(mergeFeatures('', 'X')).toBe('X')
    expect(mergeFeatures('A,B', 'X')).toBe('A,B,X')
    expect(mergeFeatures('X,A', 'X')).toBe('X,A')
  })
})

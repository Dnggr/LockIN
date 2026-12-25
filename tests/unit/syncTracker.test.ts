import { describe, it, expect, vi } from 'vitest'
import { createSyncTracker } from '../../src/sync/syncTracker'

function setup(online = true) {
  const waits: Array<{ resolve: () => void }> = []
  let isOnline = online
  let cb: () => void = () => {}
  const tracker = createSyncTracker({
    waitForPendingWrites: () => new Promise<void>((resolve) => { waits.push({ resolve }) }),
    isOnline: () => isOnline,
    onOnlineChange: (f) => { cb = f; return () => {} },
  })
  return { tracker, waits, setOnline: (v: boolean) => { isOnline = v; cb() } }
}
const tick = () => new Promise((r) => setTimeout(r, 0))

describe('syncTracker', () => {
  it('starts unknown-pending: offline at startup shows offline', () => {
    const { tracker } = setup(false)
    tracker.notifyPending()
    expect(tracker.getStatus().kind).toBe('offline')
    expect(tracker.hasUnsynced()).toBe(true)
  })

  it('saving while online, synced after the wait resolves', async () => {
    const { tracker, waits } = setup()
    expect(tracker.getStatus().kind).toBe('synced')
    tracker.run(() => Promise.resolve())
    expect(tracker.getStatus().kind).toBe('saving')
    waits[0].resolve()
    await tick()
    expect(tracker.getStatus().kind).toBe('synced')
    expect(tracker.hasUnsynced()).toBe(false)
  })

  it('only the latest wait clears pending', async () => {
    const { tracker, waits } = setup()
    tracker.run(() => Promise.resolve())
    tracker.run(() => Promise.resolve())
    waits[0].resolve()
    await tick()
    expect(tracker.getStatus().kind).toBe('saving')
    waits[1].resolve()
    await tick()
    expect(tracker.getStatus().kind).toBe('synced')
  })

  it('rejected write shows error and retry re-runs it', async () => {
    const { tracker } = setup()
    const op = vi.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValue(undefined)
    tracker.run(op)
    await tick()
    expect(tracker.getStatus()).toEqual({ kind: 'error', message: 'denied' })
    expect(tracker.hasUnsynced()).toBe(true)
    tracker.retry()
    await tick()
    expect(op).toHaveBeenCalledTimes(2)
    expect(tracker.getStatus().kind).not.toBe('error')
  })

  it('retry that fails again shows error again; run never throws', async () => {
    const { tracker } = setup()
    const op = vi.fn().mockImplementation(() => { throw new Error('sync boom') })
    expect(() => tracker.run(op)).not.toThrow()
    await tick()
    expect(tracker.getStatus()).toEqual({ kind: 'error', message: 'sync boom' })
    tracker.retry()
    await tick()
    expect(tracker.getStatus().kind).toBe('error')
  })

  it('uses fallback message for empty rejection', async () => {
    const { tracker } = setup()
    tracker.run(() => Promise.reject(undefined))
    await tick()
    expect(tracker.getStatus()).toEqual({ kind: 'error', message: 'Upload was rejected' })
  })

  it('going online flips offline to saving and notifies subscribers', () => {
    const { tracker, setOnline } = setup(false)
    tracker.notifyPending()
    const seen: string[] = []
    tracker.subscribe((s) => seen.push(s.kind))
    expect(tracker.getStatus().kind).toBe('offline')
    setOnline(true)
    expect(tracker.getStatus().kind).toBe('saving')
    expect(seen).toContain('saving')
  })
})

describe('without an account', () => {
  it('counts writes, never waits for a server, and still reports a failed write', async () => {
    const onLocalWrite = vi.fn()
    const waitForPendingWrites = vi.fn(() => new Promise<void>(() => {}))
    const t = createSyncTracker({ waitForPendingWrites, isOnline: () => false, onOnlineChange: () => () => {}, onLocalWrite })
    expect(t.getStatus()).toEqual({ kind: 'local' })
    t.run(() => new Promise(() => {}))
    t.notifyPending()
    expect(onLocalWrite).toHaveBeenCalledTimes(1)
    expect(t.getStatus()).toEqual({ kind: 'local' })
    expect(t.hasUnsynced()).toBe(false)
    expect(waitForPendingWrites).not.toHaveBeenCalled()
    t.run(() => { throw new Error('too big') })
    expect(t.getStatus()).toEqual({ kind: 'error', message: 'too big' })
  })
})

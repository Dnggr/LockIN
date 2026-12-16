import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fa = vi.hoisted(() => ({
  idCb: null as null | ((u: unknown) => void),
  user: null as null | { getIdToken: (force?: boolean) => Promise<string> },
  unsynced: false,
  log: [] as string[],
  pendingDebounce: false,
}))
vi.mock('../../src/firebase/app', () => ({
  auth: { get currentUser() { return fa.user } },
}))
vi.mock('firebase/auth', () => ({
  onIdTokenChanged: (_a: unknown, cb: (u: unknown) => void) => { fa.idCb = cb; return () => { fa.idCb = null } },
}))
const svc = vi.hoisted(() => ({
  signOutAndClear: vi.fn(async () => {}),
  signOutKeepingData: vi.fn(async () => {}),
}))
vi.mock('../../src/auth/authService', () => svc)
vi.mock('../../src/sync/index', () => ({
  flushAll: () => { fa.log.push('flushAll'); fa.unsynced = fa.unsynced || fa.pendingDebounce },
  syncTracker: { hasUnsynced: () => { fa.log.push('hasUnsynced'); return fa.unsynced } },
}))

import {
  authHealth, beginDeliberateSignOut, MARKER_KEY, NOTICE_KEY, peekSignedOutNotice, startAuthWatch,
} from '../../src/auth/authHealth'
import { reportListenError } from '../../src/sync/authErrorHook'

const flush = () => new Promise((r) => setTimeout(r, 0))
const permanent = (code = 'auth/invalid-refresh-token') => Object.assign(new Error('x'), { code })

describe('startAuthWatch', () => {
  let stop: () => void
  const reload = vi.fn()
  beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
    localStorage.clear()
    authHealth.reset()
    fa.unsynced = false
    fa.pendingDebounce = false
    fa.log.length = 0
    fa.user = { getIdToken: vi.fn(async () => 'tok') }
    stop = startAuthWatch({ intervalMs: 60_000, reload })
  })
  afterEach(() => { stop(); vi.useRealTimers() })

  it('signs out and leaves a notice when the token listener delivers null for a known user', async () => {
    fa.idCb!(fa.user)
    fa.idCb!(null)
    await flush()
    expect(svc.signOutAndClear).toHaveBeenCalledTimes(1)
    expect(sessionStorage.getItem(NOTICE_KEY)).toBe('1')
    expect(authHealth.isFailing()).toBe(true)
  })

  it('ignores null when nobody was signed in', async () => {
    fa.idCb!(null)
    await flush()
    expect(svc.signOutAndClear).not.toHaveBeenCalled()
    expect(authHealth.isFailing()).toBe(false)
  })

  it('ignores the null that a deliberate sign out in this window produces', async () => {
    fa.idCb!(fa.user)
    beginDeliberateSignOut()
    fa.idCb!(null)
    await flush()
    expect(svc.signOutAndClear).not.toHaveBeenCalled()
    expect(sessionStorage.getItem(NOTICE_KEY)).toBeNull()
    expect(reload).not.toHaveBeenCalled()
  })

  it('another window signing out only reloads this one: no notice, no clear', async () => {
    fa.idCb!(fa.user)
    localStorage.setItem(MARKER_KEY, String(Date.now()))
    fa.idCb!(null)
    await flush()
    expect(reload).toHaveBeenCalledTimes(1)
    expect(svc.signOutAndClear).not.toHaveBeenCalled()
    expect(sessionStorage.getItem(NOTICE_KEY)).toBeNull()
  })

  it('a stale marker does not hide a revoke', async () => {
    fa.idCb!(fa.user)
    localStorage.setItem(MARKER_KEY, String(Date.now() - 31_000))
    fa.idCb!(null)
    await flush()
    expect(svc.signOutAndClear).toHaveBeenCalledTimes(1)
  })

  it('the marker is cleared on the next login', () => {
    localStorage.setItem(MARKER_KEY, String(Date.now()))
    fa.idCb!(fa.user)
    expect(localStorage.getItem(MARKER_KEY)).toBeNull()
  })

  it.each(['auth/user-token-expired', 'auth/user-disabled', 'auth/invalid-refresh-token', 'auth/user-not-found'])(
    'signs out when a token check fails with %s',
    async (code) => {
      fa.user = { getIdToken: vi.fn(async () => { throw permanent(code) }) }
      fa.idCb!(fa.user)
      await flush()
      expect(svc.signOutAndClear).toHaveBeenCalledTimes(1)
      expect(authHealth.isFailing()).toBe(true)
      expect(peekSignedOutNotice()).toBe(true)
      expect(peekSignedOutNotice()).toBe(true) // reading does not clear it: the login screen mounts before the reload
    },
  )

  it('keeps unsynced edits: plain sign out, no clear', async () => {
    fa.unsynced = true
    fa.user = { getIdToken: vi.fn(async () => { throw permanent() }) }
    fa.idCb!(fa.user)
    await flush()
    expect(svc.signOutKeepingData).toHaveBeenCalledTimes(1)
    expect(svc.signOutAndClear).not.toHaveBeenCalled()
  })

  it('flushes a debounced edit before deciding, so it is kept', async () => {
    fa.pendingDebounce = true // an autosave still inside its debounce: unsynced only once flushed
    fa.user = { getIdToken: vi.fn(async () => { throw permanent() }) }
    fa.idCb!(fa.user)
    await flush()
    expect(fa.log.slice(0, 2)).toEqual(['flushAll', 'hasUnsynced'])
    expect(svc.signOutKeepingData).toHaveBeenCalledTimes(1)
    expect(svc.signOutAndClear).not.toHaveBeenCalled()
  })

  it("a token refresh in another window or a repeat event does not clear a sign-out marker", () => {
    const u = { uid: 'u1', getIdToken: vi.fn(async () => 'tok') }
    fa.user = u
    fa.idCb!(u)
    localStorage.setItem(MARKER_KEY, String(Date.now()))
    fa.idCb!(u)
    expect(localStorage.getItem(MARKER_KEY)).not.toBeNull()
    fa.idCb!({ ...u, uid: 'u2' })
    expect(localStorage.getItem(MARKER_KEY)).toBeNull()
  })

  it('releases the in-flight guard after 30 s even if getIdToken never settles', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000)
    const getIdToken = vi.fn(() => new Promise<string>(() => {}))
    fa.user = { getIdToken }
    stop()
    stop = startAuthWatch({ intervalMs: 10_000, reload })
    fa.idCb!(fa.user)
    await vi.advanceTimersByTimeAsync(25_000)
    expect(getIdToken).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(getIdToken.mock.calls.length).toBeGreaterThan(1)
  })

  it('keeps the session on a network error', async () => {
    fa.user = { getIdToken: vi.fn(async () => { throw permanent('auth/network-request-failed') }) }
    fa.idCb!(fa.user)
    await flush()
    expect(svc.signOutAndClear).not.toHaveBeenCalled()
    expect(authHealth.isFailing()).toBe(false)
  })

  it('a forced refresh that re-fires the token listener does not loop', async () => {
    const getIdToken = vi.fn(async () => { fa.idCb?.(fa.user); return 'tok' })
    fa.user = { getIdToken }
    fa.idCb!(fa.user)
    await flush()
    await flush()
    expect(getIdToken).toHaveBeenCalledTimes(1)
  })

  it('runs one check at a time', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000)
    let release!: () => void
    const getIdToken = vi.fn(() => new Promise<string>((r) => { release = () => r('t') }))
    fa.user = { getIdToken }
    stop()
    stop = startAuthWatch({ intervalMs: 1000, reload })
    fa.idCb!(fa.user)
    await vi.advanceTimersByTimeAsync(3000)
    expect(getIdToken).toHaveBeenCalledTimes(1)
    release()
  })

  it('focus and online checks run at most once per 60 s', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000)
    const getIdToken = vi.fn(async () => 'tok')
    fa.user = { getIdToken }
    stop()
    stop = startAuthWatch({ intervalMs: 3_600_000, reload })
    fa.idCb!(fa.user)
    await vi.advanceTimersByTimeAsync(0)
    expect(getIdToken).toHaveBeenCalledTimes(1)
    window.dispatchEvent(new Event('focus'))
    window.dispatchEvent(new Event('online'))
    await vi.advanceTimersByTimeAsync(10_000)
    expect(getIdToken).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(60_000)
    window.dispatchEvent(new Event('focus'))
    await vi.advanceTimersByTimeAsync(0)
    expect(getIdToken).toHaveBeenCalledTimes(2)
  })

  it('checks on a timer too', async () => {
    vi.useFakeTimers()
    stop()
    const getIdToken = vi.fn(async () => 'tok')
    fa.user = { getIdToken }
    stop = startAuthWatch({ intervalMs: 1000, reload })
    fa.idCb!(fa.user)
    await vi.advanceTimersByTimeAsync(1000)
    expect(getIdToken).toHaveBeenCalledTimes(2)
    expect(getIdToken).toHaveBeenLastCalledWith(true)
  })

  it('a permission-denied snapshot error triggers a check; other errors do not', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000)
    const getIdToken = vi.fn(async () => 'tok')
    fa.user = { getIdToken }
    stop()
    stop = startAuthWatch({ intervalMs: 3_600_000, reload })
    fa.idCb!(fa.user)
    await vi.advanceTimersByTimeAsync(61_000)
    reportListenError(Object.assign(new Error('x'), { code: 'unavailable' }))
    await vi.advanceTimersByTimeAsync(0)
    expect(getIdToken).toHaveBeenCalledTimes(1)
    reportListenError(Object.assign(new Error('x'), { code: 'permission-denied' }))
    await vi.advanceTimersByTimeAsync(0)
    expect(getIdToken).toHaveBeenCalledTimes(2)
  })
})

describe('signed-out notice lifetime', () => {
  it('is cleared on the next login', () => {
    sessionStorage.setItem(NOTICE_KEY, '1')
    authHealth.reset()
    const stop = startAuthWatch({ reload: () => {} })
    fa.idCb!({ getIdToken: async () => 't' })
    expect(peekSignedOutNotice()).toBe(false)
    stop()
  })
})

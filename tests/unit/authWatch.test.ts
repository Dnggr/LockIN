import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fa = vi.hoisted(() => ({
  idCb: null as null | ((u: unknown) => void),
  user: null as null | { getIdToken: (force?: boolean) => Promise<string> },
}))
vi.mock('../../src/firebase/app', () => ({
  auth: { get currentUser() { return fa.user } },
}))
vi.mock('firebase/auth', () => ({
  onIdTokenChanged: (_a: unknown, cb: (u: unknown) => void) => { fa.idCb = cb; return () => { fa.idCb = null } },
}))
const signOutAndClear = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../../src/auth/authService', () => ({ signOutAndClear }))

import { authHealth, NOTICE_KEY, startAuthWatch, takeSignedOutNotice } from '../../src/auth/authHealth'

const flush = () => new Promise((r) => setTimeout(r, 0))

describe('startAuthWatch', () => {
  let stop: () => void
  beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
    authHealth.reset()
    fa.user = { getIdToken: vi.fn(async () => 'tok') }
    stop = startAuthWatch(60_000)
  })
  afterEach(() => stop())

  it('signs out and leaves a notice when the token listener delivers null for a known user', async () => {
    fa.idCb!(fa.user)
    fa.idCb!(null)
    await flush()
    expect(signOutAndClear).toHaveBeenCalledTimes(1)
    expect(sessionStorage.getItem(NOTICE_KEY)).toBe('1')
    expect(authHealth.isFailing()).toBe(true)
  })

  it('ignores null when nobody was signed in', async () => {
    fa.idCb!(null)
    await flush()
    expect(signOutAndClear).not.toHaveBeenCalled()
    expect(authHealth.isFailing()).toBe(false)
  })

  it('ignores the null that a deliberate sign out produces', async () => {
    fa.idCb!(fa.user)
    authHealth.markSigningOut()
    fa.idCb!(null)
    await flush()
    expect(signOutAndClear).not.toHaveBeenCalled()
    expect(sessionStorage.getItem(NOTICE_KEY)).toBeNull()
  })

  it.each(['auth/user-token-expired', 'auth/user-disabled', 'auth/invalid-refresh-token', 'auth/user-not-found'])(
    'signs out when a token check fails with %s',
    async (code) => {
      fa.user = { getIdToken: vi.fn(async () => { throw Object.assign(new Error('x'), { code }) }) }
      fa.idCb!(fa.user)
      window.dispatchEvent(new Event('focus'))
      await flush()
      expect(signOutAndClear).toHaveBeenCalledTimes(1)
      expect(authHealth.isFailing()).toBe(true)
      expect(takeSignedOutNotice()).toBe(true)
      expect(takeSignedOutNotice()).toBe(false)
    },
  )

  it('keeps the session on a network error', async () => {
    fa.user = { getIdToken: vi.fn(async () => { throw Object.assign(new Error('x'), { code: 'auth/network-request-failed' }) }) }
    fa.idCb!(fa.user)
    window.dispatchEvent(new Event('online'))
    await flush()
    expect(signOutAndClear).not.toHaveBeenCalled()
    expect(authHealth.isFailing()).toBe(false)
  })

  it('checks on a timer too', async () => {
    vi.useFakeTimers()
    stop()
    const getIdToken = vi.fn(async () => { throw Object.assign(new Error('x'), { code: 'auth/invalid-refresh-token' }) })
    fa.user = { getIdToken }
    stop = startAuthWatch(1000)
    fa.idCb!(fa.user)
    await vi.advanceTimersByTimeAsync(1000)
    vi.useRealTimers()
    expect(getIdToken).toHaveBeenCalledWith(true)
    expect(signOutAndClear).toHaveBeenCalledTimes(1)
  })
})

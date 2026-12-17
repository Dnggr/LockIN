import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const log: string[] = []
const fail = vi.hoisted(() => ({ clear: false, signOut: false, hang: '' }))
vi.mock('../../src/firebase/app', () => ({ auth: { name: 'auth' }, db: { name: 'db' } }))
vi.mock('../../src/sync/index', () => ({
  flushAll: () => log.push('flushAll'),
  waitForLocalCommit: async () => {
    log.push('localCommit')
    if (fail.hang === 'commit') await new Promise(() => {})
  },
}))
vi.mock('firebase/firestore', () => ({
  terminate: async () => {
    log.push('terminate')
    if (fail.hang === 'terminate') await new Promise(() => {})
  },
  clearIndexedDbPersistence: async () => {
    log.push('clearIndexedDbPersistence')
    if (fail.clear) throw new Error('clear boom')
  },
}))
vi.mock('firebase/auth', () => ({
  signOut: async () => {
    log.push('signOut')
    if (fail.hang === 'signOut') await new Promise(() => {})
    if (fail.signOut) throw new Error('signOut boom')
  },
  onAuthStateChanged: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
  signInWithCredential: vi.fn(),
  GoogleAuthProvider: { credential: vi.fn() },
}))

import { friendlyAuthError, signOutAndClear, signOutKeepingData } from '../../src/auth/authService'

describe('signOutAndClear', () => {
  beforeEach(() => { log.length = 0; localStorage.clear() })

  it('runs in order and clears cursors only', async () => {
    localStorage.setItem('lockin.cursor.u1.pages', '5')
    localStorage.setItem('lockin.theme', 'dark')
    localStorage.setItem('lockin.timer', '{}')
    await signOutAndClear({ reload: () => { log.push('reload') } })
    expect(localStorage.getItem('lockin.timer')).toBeNull()
    expect(log).toEqual(['flushAll', 'localCommit', 'terminate', 'clearIndexedDbPersistence', 'signOut', 'reload'])
    expect(localStorage.getItem('lockin.cursor.u1.pages')).toBeNull()
    expect(localStorage.getItem('lockin.theme')).toBe('dark')
  })

  it('clears typed note copies and review drafts, and keeps device settings', async () => {
    localStorage.setItem('lockin.pendingNotes.u1', '{}')
    localStorage.setItem('lockin.review.draft.u1.2026-12-14', '{}')
    localStorage.setItem('lockin.review.draft.u2.2026-12-14', '{}')
    localStorage.setItem('lockin.motion', 'off')
    localStorage.setItem('lockin.deviceName', 'Laptop')
    await signOutAndClear({ reload: () => {} })
    expect(Object.keys(localStorage).filter((k) => k !== 'lockin.signingOut').sort()).toEqual(['lockin.deviceName', 'lockin.motion'])
  })

  it('clears the Sunday auto-open key so the next account gets its own', async () => {
    localStorage.setItem('lockin.review.autoOpened', '2026-12-20')
    await signOutAndClear({ reload: () => {} })
    expect(localStorage.getItem('lockin.review.autoOpened')).toBeNull()
  })

  describe('failures', () => {
    beforeEach(() => {
      fail.clear = false
      fail.signOut = false
      fail.hang = ''
      vi.spyOn(console, 'error').mockImplementation(() => {})
      localStorage.setItem('lockin.cursor.u1.pages', '5')
    })
    afterEach(() => vi.restoreAllMocks())

    it('clearIndexedDbPersistence rejects: signOut and reload still run, cursors removed', async () => {
      fail.clear = true
      await signOutAndClear({ reload: () => { log.push('reload') } })
      expect(log.slice(-2)).toEqual(['signOut', 'reload'])
      expect(localStorage.getItem('lockin.cursor.u1.pages')).toBeNull()
    })

    it.each(['commit', 'terminate', 'signOut'])('a hanging %s step never blocks logout', async (step) => {
      vi.useFakeTimers()
      fail.hang = step
      const p = signOutAndClear({ reload: () => { log.push('reload') } })
      await vi.advanceTimersByTimeAsync(30_000)
      await p
      vi.useRealTimers()
      fail.hang = ''
      expect(log.at(-2)).toBe('signOut')
      expect(log.at(-1)).toBe('reload')
      expect(console.error).toHaveBeenCalled()
      expect(localStorage.getItem('lockin.cursor.u1.pages')).toBeNull()
    })

    it('signOutKeepingData flushes, signs out and reloads, without terminate or clear', async () => {
      await signOutKeepingData({ reload: () => { log.push('reload') } })
      expect(log).toEqual(['flushAll', 'localCommit', 'signOut', 'reload'])
      expect(localStorage.getItem('lockin.cursor.u1.pages')).toBe('5')
    })

    it('signOut rejects: reload still runs, cursors removed', async () => {
      fail.signOut = true
      await signOutAndClear({ reload: () => { log.push('reload') } })
      expect(log.at(-1)).toBe('reload')
      expect(localStorage.getItem('lockin.cursor.u1.pages')).toBeNull()
    })
  })
})

describe('friendlyAuthError', () => {
  it('maps codes', () => {
    expect(friendlyAuthError('auth/wrong-password')).toBe('Wrong email or password.')
    expect(friendlyAuthError('auth/invalid-credential')).toBe('Wrong email or password.')
    expect(friendlyAuthError('auth/user-not-found')).toBe('Wrong email or password.')
    expect(friendlyAuthError('auth/network-request-failed')).toBe('No internet. The first login on this device needs internet.')
    expect(friendlyAuthError('auth/email-already-in-use')).toBe('An account with this email already exists.')
    expect(friendlyAuthError('auth/weak-password')).toBe('Password must be at least 6 characters.')
    expect(friendlyAuthError('auth/invalid-email')).toBe('That email address is not valid.')
    expect(friendlyAuthError('nope')).toBe('Something went wrong. Try again.')
  })
})

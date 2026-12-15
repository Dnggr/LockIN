import { beforeEach, describe, expect, it, vi } from 'vitest'

const log: string[] = []
vi.mock('../../src/firebase/app', () => ({ auth: { name: 'auth' }, db: { name: 'db' } }))
vi.mock('../../src/sync/index', () => ({
  flushAll: () => log.push('flushAll'),
  waitForLocalCommit: async () => { log.push('localCommit') },
}))
vi.mock('firebase/firestore', () => ({
  terminate: async () => { log.push('terminate') },
  clearIndexedDbPersistence: async () => { log.push('clearIndexedDbPersistence') },
}))
vi.mock('firebase/auth', () => ({
  signOut: async () => { log.push('signOut') },
  onAuthStateChanged: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
  signInWithCredential: vi.fn(),
  GoogleAuthProvider: { credential: vi.fn() },
}))

import { friendlyAuthError, signOutAndClear } from '../../src/auth/authService'

describe('signOutAndClear', () => {
  beforeEach(() => { log.length = 0; localStorage.clear() })

  it('runs in order and clears cursors only', async () => {
    localStorage.setItem('lockin.cursor.u1.pages', '5')
    localStorage.setItem('lockin.theme', 'dark')
    await signOutAndClear({ reload: () => { log.push('reload') } })
    expect(log).toEqual(['flushAll', 'localCommit', 'terminate', 'clearIndexedDbPersistence', 'signOut', 'reload'])
    expect(localStorage.getItem('lockin.cursor.u1.pages')).toBeNull()
    expect(localStorage.getItem('lockin.theme')).toBe('dark')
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

import { beforeEach, describe, expect, it, vi } from 'vitest'

const platform = vi.hoisted(() => ({ value: 'android' }))
const plugin = vi.hoisted(() => ({ signInWithGoogle: vi.fn() }))
const fb = vi.hoisted(() => ({
  signInWithCredential: vi.fn(),
  credential: vi.fn((t: string) => ({ tok: t })),
}))

vi.mock('../../src/firebase/app', () => ({ auth: { name: 'auth' }, db: {} }))
vi.mock('../../src/sync/index', () => ({ flushAll: vi.fn(), waitForLocalCommit: vi.fn() }))
vi.mock('firebase/firestore', () => ({ terminate: vi.fn(), clearIndexedDbPersistence: vi.fn() }))
vi.mock('../../src/platform', () => ({ getPlatform: () => platform.value }))
vi.mock('@capacitor-firebase/authentication', () => ({ FirebaseAuthentication: plugin }))
vi.mock('firebase/auth', () => ({
  onAuthStateChanged: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
  signOut: vi.fn(),
  signInWithCredential: fb.signInWithCredential,
  GoogleAuthProvider: { credential: fb.credential },
}))

import { signInGoogle } from '../../src/auth/authService'

describe('signInGoogle on Android', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    platform.value = 'android'
  })

  it('exchanges the native Google idToken for a Firebase credential', async () => {
    plugin.signInWithGoogle.mockResolvedValue({ credential: { idToken: 'tok-1' } })
    await signInGoogle()
    expect(fb.credential).toHaveBeenCalledWith('tok-1')
    expect(fb.signInWithCredential).toHaveBeenCalledWith({ name: 'auth' }, { tok: 'tok-1' })
  })

  it('fails clearly when Google returns no idToken', async () => {
    plugin.signInWithGoogle.mockResolvedValue({ credential: null })
    await expect(signInGoogle()).rejects.toThrow(/no ID token/i)
    expect(fb.signInWithCredential).not.toHaveBeenCalled()
  })

  it('does not touch the plugin on web', async () => {
    platform.value = 'web'
    await expect(signInGoogle()).rejects.toThrow(/desktop and Android/)
    expect(plugin.signInWithGoogle).not.toHaveBeenCalled()
  })
})

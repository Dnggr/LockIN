import { FirebaseAuthentication } from '@capacitor-firebase/authentication'
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth'
import { clearIndexedDbPersistence, terminate } from 'firebase/firestore'
import { useEffect, useState } from 'react'
import { auth, db } from '../firebase/app'
import { getPlatform } from '../platform'
import { flushAll, waitForLocalCommit } from '../sync/index'

export async function signUpEmail(email: string, password: string): Promise<void> {
  await createUserWithEmailAndPassword(auth, email, password)
}

export async function signInEmail(email: string, password: string): Promise<void> {
  await signInWithEmailAndPassword(auth, email, password)
}

export async function resetPassword(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email)
}

export async function signInGoogle(): Promise<void> {
  const platform = getPlatform()
  if (platform === 'electron') {
    const { idToken } = await window.lockin!.googleSignIn()
    await signInWithCredential(auth, GoogleAuthProvider.credential(idToken))
    return
  }
  if (platform === 'android') {
    const result = await FirebaseAuthentication.signInWithGoogle()
    const idToken = result.credential?.idToken
    if (!idToken) throw new Error('Google sign-in returned no ID token. Try again.')
    await signInWithCredential(auth, GoogleAuthProvider.credential(idToken))
    return
  }
  throw new Error('Google sign-in is only in the desktop and Android apps.')
}

export async function signOutAndClear(
  deps: { reload?: () => void } = {},
): Promise<void> {
  const reload = deps.reload ?? (() => location.reload())
  try {
    flushAll()
    await waitForLocalCommit(db)
    await terminate(db)
    await clearIndexedDbPersistence(db)
  } catch (err) {
    console.error('Logout cleanup failed', err)
  }
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith('lockin.cursor.')) localStorage.removeItem(key)
  }
  try {
    await signOut(auth)
  } catch (err) {
    console.error('Sign out failed', err)
  }
  reload()
}

const NO_NET = 'No internet. The first login on this device needs internet.'

export function friendlyAuthError(code: string): string {
  switch (code) {
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
      return 'Wrong email or password.'
    case 'auth/network-request-failed':
      return NO_NET
    case 'auth/email-already-in-use':
      return 'An account with this email already exists.'
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.'
    case 'auth/invalid-email':
      return 'That email address is not valid.'
    default:
      return 'Something went wrong. Try again.'
  }
}

export function useAuthUser(): { user: User | null; ready: boolean } {
  const [state, setState] = useState<{ user: User | null; ready: boolean }>({ user: null, ready: false })
  useEffect(() => onAuthStateChanged(auth, (user) => setState({ user, ready: true })), [])
  return state
}

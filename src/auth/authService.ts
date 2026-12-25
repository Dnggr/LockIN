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
import { PENDING_NOTES_PREFIX } from '../notes/pendingNotes'
import { REVIEW_DRAFT_PREFIX } from '../review/reviewDraft'
import { AUTO_OPEN_KEY } from '../review/autoOpenKey'
import { flushAll, waitForLocalCommit } from '../sync/index'
import { beginDeliberateSignOut } from './authHealth'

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

const STEP_TIMEOUT_MS = 5000

/** Rejects if a cleanup step hangs (for example on a dead session), so logout can never get stuck. */
function withTimeout<T>(p: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const limit = new Promise<never>((_, rej) => {
    timer = setTimeout(() => rej(new Error(`${label} timed out`)), STEP_TIMEOUT_MS)
  })
  return Promise.race([p, limit]).finally(() => clearTimeout(timer))
}

async function commitLocalEdits(): Promise<void> {
  try {
    flushAll()
    await withTimeout(waitForLocalCommit(db), 'waitForLocalCommit')
  } catch (err) {
    console.error('Logout cleanup failed', err)
  }
}

async function finishSignOut(reload: () => void): Promise<void> {
  try {
    await withTimeout(signOut(auth), 'signOut')
  } catch (err) {
    console.error('Sign out failed', err)
  }
  reload()
}

export async function signOutAndClear(
  deps: { reload?: () => void } = {},
): Promise<void> {
  const reload = deps.reload ?? (() => location.reload())
  beginDeliberateSignOut()
  await commitLocalEdits()
  try {
    await withTimeout(terminate(db), 'terminate')
    await withTimeout(clearIndexedDbPersistence(db), 'clearIndexedDbPersistence')
  } catch (err) {
    console.error('Logout cleanup failed', err)
  }
  for (const key of Object.keys(localStorage)) {
    // Cursors, and everything typed on this device that has not reached the account: notes and review drafts.
    if (['lockin.cursor.', PENDING_NOTES_PREFIX, REVIEW_DRAFT_PREFIX].some((p) => key.startsWith(p))) localStorage.removeItem(key)
  }
  localStorage.removeItem('lockin.timer')
  localStorage.removeItem(AUTO_OPEN_KEY)
  await finishSignOut(reload)
}

/**
 * Sign out but leave the device cache alone: Firestore keeps the account's queued writes, and they
 * sync if the same account logs in again. Used when the login was revoked while edits were unsynced.
 */
export async function signOutKeepingData(deps: { reload?: () => void } = {}): Promise<void> {
  const reload = deps.reload ?? (() => location.reload())
  beginDeliberateSignOut()
  await commitLocalEdits()
  await finishSignOut(reload)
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
    case 'auth/missing-email':
      return 'Type your email first.'
    case 'auth/missing-password':
      return 'Type a password.'
    case 'auth/too-many-requests':
      return 'Too many tries. Wait a few minutes, or reset your password.'
    case 'auth/user-disabled':
      return 'This account is turned off.'
    case 'auth/operation-not-allowed':
    case 'auth/configuration-not-found':
      return 'This Firebase project does not allow email logins yet. In the Firebase console, open Authentication and enable Email/Password.'
    case 'auth/api-key-not-valid.-please-pass-a-valid-api-key.':
    case 'auth/invalid-api-key':
      return 'Firebase does not accept this API key. Check your Firebase project settings.'
    default:
      return 'Something went wrong. Try again.'
  }
}

export function useAuthUser(): { user: User | null; ready: boolean } {
  const [state, setState] = useState<{ user: User | null; ready: boolean }>({ user: null, ready: false })
  useEffect(() => onAuthStateChanged(auth, (user) => setState({ user, ready: true })), [])
  return state
}

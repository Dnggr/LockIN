import { onIdTokenChanged } from 'firebase/auth'
import { auth } from '../firebase/app'
import { signOutAndClear } from './authService'

export const NOTICE_KEY = 'lockin.signedOutNotice'

/** Token errors that will never fix themselves: the server no longer accepts this login. */
const PERMANENT = new Set([
  'auth/user-token-expired',
  'auth/user-disabled',
  'auth/invalid-refresh-token',
  'auth/user-not-found',
])

let failing = false
let signingOut = false
const subs = new Set<() => void>()
const emit = () => subs.forEach((cb) => cb())

export const authHealth = {
  isFailing: () => failing,
  subscribe(cb: () => void) {
    subs.add(cb)
    return () => { subs.delete(cb) }
  },
  /** Called by signOutAndClear, so the null it causes is not mistaken for a revoked login. */
  markSigningOut() { signingOut = true },
  reset() { failing = false; signingOut = false; emit() },
}

/** True once after a forced sign-out, so the login screen can explain it. */
export function takeSignedOutNotice(): boolean {
  const had = sessionStorage.getItem(NOTICE_KEY) === '1'
  sessionStorage.removeItem(NOTICE_KEY)
  return had
}

/**
 * Firebase never signs a user out by itself when the refresh token is rejected: it keeps the
 * stale user and Firestore just logs "Fetching auth token failed". So the app checks for itself:
 * on every token-listener null for a known user, and by forcing a token refresh on a timer and
 * whenever the window regains focus or the network returns. Only permanent errors count;
 * network errors keep the session (the user may just be offline).
 */
export function startAuthWatch(intervalMs = 5 * 60_000): () => void {
  let hadUser = false

  function revoke() {
    if (signingOut || failing) return
    failing = true
    sessionStorage.setItem(NOTICE_KEY, '1')
    emit()
    void signOutAndClear()
  }

  async function check() {
    const user = auth.currentUser
    if (!user || signingOut || failing) return
    try {
      await user.getIdToken(true)
    } catch (err) {
      if (PERMANENT.has((err as { code?: string })?.code ?? '')) revoke()
    }
  }

  const unsub = onIdTokenChanged(auth, (user) => {
    if (user) {
      hadUser = true
      void check()
    } else if (hadUser) {
      hadUser = false
      revoke()
    }
  })
  const timer = setInterval(() => void check(), intervalMs)
  const onWake = () => void check()
  window.addEventListener('focus', onWake)
  window.addEventListener('online', onWake)
  return () => {
    unsub()
    clearInterval(timer)
    window.removeEventListener('focus', onWake)
    window.removeEventListener('online', onWake)
  }
}

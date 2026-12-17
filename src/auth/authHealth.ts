import { onIdTokenChanged } from 'firebase/auth'
import { auth } from '../firebase/app'
import { setAuthErrorHandler } from '../sync/authErrorHook'
import { flushAll, syncTracker } from '../sync/index'
import { signOutAndClear, signOutKeepingData } from './authService'

export const NOTICE_KEY = 'lockin.signedOutNotice'
/** localStorage, so every window of the app learns that a sign out was deliberate. */
export const MARKER_KEY = 'lockin.signingOut'
const MARKER_TTL_MS = 30_000
const MIN_CHECK_GAP_MS = 60_000
const IN_FLIGHT_MAX_MS = 30_000

/** Token errors that will never fix themselves: the server no longer accepts this login. */
const PERMANENT = new Set([
  'auth/user-token-expired',
  'auth/user-disabled',
  'auth/invalid-refresh-token',
  'auth/user-not-found',
])
const AUTH_LISTEN_ERRORS = new Set(['permission-denied', 'unauthenticated'])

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
  reset() { failing = false; signingOut = false; emit() },
}

/**
 * Call before anything that signs the user out on purpose (log out, delete account), so the auth
 * watch does not mistake the resulting null for a revoked login. Other windows see the marker too.
 */
export function beginDeliberateSignOut(): void {
  signingOut = true
  localStorage.setItem(MARKER_KEY, String(Date.now()))
}

export function cancelDeliberateSignOut(): void {
  signingOut = false
  localStorage.removeItem(MARKER_KEY)
}

function markerFresh(): boolean {
  const at = Number(localStorage.getItem(MARKER_KEY))
  return at > 0 && Date.now() - at < MARKER_TTL_MS
}

/** Reading does not clear it: the login screen mounts before the page reloads, then must show it again. */
export function peekSignedOutNotice(): boolean {
  return sessionStorage.getItem(NOTICE_KEY) === '1'
}

export interface AuthWatchOptions { intervalMs?: number; reload?: () => void }

/**
 * Firebase never signs a user out by itself when the refresh token is rejected: it keeps the
 * stale user and Firestore just logs "Fetching auth token failed". So the app checks for itself:
 * a null from `onIdTokenChanged` for a known user, and a forced token refresh once at sign-in,
 * on a timer, when the window regains focus or the network returns (at most once a minute), and
 * when a Firestore listener fails with permission-denied or unauthenticated. Only permanent
 * errors count; network errors keep the session (the user may just be offline).
 * The listener never starts a check on later token changes: a forced refresh itself changes the token.
 */
export function startAuthWatch(opts: AuthWatchOptions = {}): () => void {
  const intervalMs = opts.intervalMs ?? 15 * 60_000
  const reload = opts.reload ?? (() => location.reload())
  let hadUser = false
  let inFlightSince = 0 // 0 = no check running
  let lastUid: string | null = null
  let last = 0

  function revoke() {
    if (signingOut || failing) return
    failing = true
    sessionStorage.setItem(NOTICE_KEY, '1')
    emit()
    // Flush first: an edit still inside its autosave debounce only counts as unsynced once queued.
    flushAll()
    // Unsynced edits stay on the device for this account; otherwise leave nothing behind.
    void (syncTracker.hasUnsynced() ? signOutKeepingData() : signOutAndClear())
  }

  async function check() {
    const user = auth.currentUser
    if (!user || signingOut || failing) return
    // A getIdToken that never settles must not block checks forever.
    if (inFlightSince !== 0 && Date.now() - inFlightSince < IN_FLIGHT_MAX_MS) return
    inFlightSince = Date.now()
    last = Date.now()
    try {
      await user.getIdToken(true)
    } catch (err) {
      if (PERMANENT.has((err as { code?: string })?.code ?? '')) revoke()
    } finally {
      inFlightSince = 0
    }
  }

  const checkThrottled = () => {
    if (Date.now() - last >= MIN_CHECK_GAP_MS) void check()
  }

  const unsub = onIdTokenChanged(auth, (user) => {
    if (user) {
      // Only a new login clears these. A token refresh (any window) must not erase another window's marker.
      if (!hadUser || user.uid !== lastUid) {
        localStorage.removeItem(MARKER_KEY)
        sessionStorage.removeItem(NOTICE_KEY)
      }
      lastUid = user.uid
      if (!hadUser) {
        hadUser = true
        void check()
      }
    } else if (hadUser) {
      hadUser = false
      if (signingOut) return
      if (markerFresh()) reload() // another window signed out on purpose
      else revoke()
    }
  })
  const timer = setInterval(() => void check(), intervalMs)
  window.addEventListener('focus', checkThrottled)
  window.addEventListener('online', checkThrottled)
  setAuthErrorHandler((err) => {
    if (AUTH_LISTEN_ERRORS.has((err as { code?: string })?.code ?? '')) checkThrottled()
  })
  return () => {
    unsub()
    clearInterval(timer)
    window.removeEventListener('focus', checkThrottled)
    window.removeEventListener('online', checkThrottled)
    setAuthErrorHandler(null)
  }
}

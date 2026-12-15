import { doc, getDocFromCache, type Firestore } from 'firebase/firestore'

const fns = new Set<() => void>()

export function registerFlush(fn: () => void): () => void {
  fns.add(fn)
  return () => { fns.delete(fn) }
}

export function flushAll(): void {
  for (const fn of [...fns]) {
    try {
      fn()
    } catch (err) {
      console.error('flush failed', err)
    }
  }
}

/**
 * Firestore runs local operations in order, so once this cache read settles,
 * every earlier write is in IndexedDB. The doc does not exist: the not-found /
 * unavailable error is expected and swallowed.
 */
export async function waitForLocalCommit(db: Firestore): Promise<void> {
  try {
    await getDocFromCache(doc(db, '__lockin/commit'))
  } catch {
    // expected
  }
}

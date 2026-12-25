import { currentLocalDb, deleteLocalDbs } from './localDb'
import { localWrites, WRITES_KEY } from './writeCount'

/**
 * Firestore keeps every write until a server confirms it, whole note text included. Without an account
 * none ever does, so months of autosaves would pile up on the device. Past this many writes the next
 * start copies the current documents into a fresh database, one write each, and switches to it.
 */
export const COMPACT_AFTER = 1500
/** The switch is in localStorage, which reaches the disk seconds later: the old copy outlives that. */
const CLEAN_DELAY_MS = 60_000
const LOCK = 'lockin.local-db'

const openedDb = currentLocalDb()

/** Runs `work` only if no other window has the local database open. False when one has. */
export async function withLocalDbAlone(work: () => Promise<void>): Promise<boolean> {
  return navigator.locks.request(LOCK, { ifAvailable: true }, async (lock) => {
    if (lock) await work()
    return lock !== null
  })
}

/** Held until the page goes away, so no other window rewrites the database under this one. */
function holdLocalDb(): Promise<void> {
  return new Promise((held) => {
    void navigator.locks.request(LOCK, { mode: 'shared' }, () => {
      held()
      return new Promise<void>(() => {})
    })
  })
}

/** Call before the first render without an account. Never rejects: at worst the database stays as it is. */
export async function tidyLocalDb(reload: () => void = () => location.reload()): Promise<void> {
  if (localWrites() >= COMPACT_AFTER) {
    try {
      let switched = false
      await withLocalDbAlone(async () => {
        await (await import('./compact')).compactLocal()
        switched = true
      })
      if (switched) {
        reload()
        return new Promise(() => {})
      }
    } catch (err) {
      console.error('Tidying the local database failed', err)
      // Not again at every start.
      localStorage.setItem(WRITES_KEY, String(COMPACT_AFTER / 2))
    }
  }
  await holdLocalDb()
  // Another window switched databases while this one was opening.
  if (currentLocalDb() !== openedDb) {
    reload()
    return new Promise(() => {})
  }
  // Asks the browser not to evict the only copy when the disk runs low. The apps have it granted.
  void navigator.storage?.persist?.().catch(() => {})
  setTimeout(() => {
    if (currentLocalDb() === openedDb) void deleteLocalDbs(openedDb).catch(() => {})
  }, CLEAN_DELAY_MS)
}

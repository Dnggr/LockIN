import { Timestamp } from 'firebase/firestore'

export type SyncCursor = { get(): Timestamp; advance(t: Timestamp): void; clear(): void }

export function createSyncCursor(storage: Storage, uid: string): SyncCursor {
  const key = `lockin.cursor.${uid}.pages`
  const read = () => {
    const n = Number(storage.getItem(key))
    return Number.isFinite(n) ? n : 0
  }
  return {
    get: () => Timestamp.fromMillis(read()),
    advance(t) {
      const ms = t.toMillis()
      if (ms > read()) storage.setItem(key, String(ms))
    },
    clear: () => storage.removeItem(key),
  }
}

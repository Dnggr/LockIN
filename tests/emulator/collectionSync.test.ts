// @vitest-environment node
import { doc, serverTimestamp, setDoc, type QueryDocumentSnapshot } from 'firebase/firestore'
import { afterEach, describe, expect, it } from 'vitest'
import { startCollectionSync } from '../../src/sync/collectionSync'
import { createSyncCursor } from '../../src/sync/syncCursor'
import { closeAllDevices, memoryStorage, openDevice, uniqueEmail, waitFor } from './helpers'

afterEach(async () => {
  await closeAllDevices()
})

interface Item { id: string; title: string }
const toItem = (s: QueryDocumentSnapshot): Item => ({ id: s.id, title: String(s.data({ serverTimestamps: 'none' }).title ?? '') })

describe('collectionSync', () => {
  it('syncs one collection between two devices and keeps others apart', { timeout: 20000 }, async () => {
    const email = uniqueEmail('collsync')
    const a = await openDevice(email, true)
    const b = await openDevice(email, false)
    await setDoc(doc(a.db, 'users', a.uid, 'tasks', 't1'), { title: 'task one', syncedAt: serverTimestamp() })
    await setDoc(doc(a.db, 'users', a.uid, 'pages', 'p1'), { title: 'page one', syncedAt: serverTimestamp() })

    const storage = memoryStorage()
    let items: Item[] = []
    let synced = 0
    const stop = startCollectionSync<Item>({
      ctx: b.ctx,
      uid: b.uid,
      collection: 'tasks',
      toModel: toItem,
      onItems: (i) => { items = i },
      onServerSynced: () => { synced++ },
      isOnline: () => true,
      notifyPending: () => {},
      storage,
    })
    await waitFor(() => items.some((i) => i.id === 't1'), 10000, 'task reaches device B')
    await waitFor(() => Number(storage.getItem(`lockin.cursor.${b.uid}.tasks`)) > 0, 10000, 'tasks cursor advances')
    expect(synced).toBeGreaterThan(0)
    expect(items.map((i) => i.id)).toEqual(['t1'])
    expect(storage.getItem(`lockin.cursor.${b.uid}.pages`)).toBeNull()
    expect(createSyncCursor(storage, b.uid, 'tasks').get().toMillis()).toBeGreaterThan(0)
    stop()
  })
})

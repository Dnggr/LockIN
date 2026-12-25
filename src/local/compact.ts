import { collection, doc, getDocsFromCache, type DocumentData, type Firestore, type QueryDocumentSnapshot } from 'firebase/firestore'
import { commit, sizeOf, toBatches, type Write } from '../account/batches'
import { EXPORT_COLLECTIONS, inChunks } from '../account/exportData'
import { db } from '../firebase/app'
import { LOCAL_UID } from '../firebase/mode'
import { LOCAL_DB_KEY, openLocalDb } from './localDb'
import { WRITES_KEY } from './writeCount'

/** Copies everything under the local user. Returns how many documents it wrote. */
export async function copyLocalData(from: Firestore, to: Firestore): Promise<number> {
  const writes: Write[] = []
  const add = (d: QueryDocumentSnapshot) => {
    // The estimate is the local time of the write; real times order a note's history.
    const data: DocumentData = d.data({ serverTimestamps: 'estimate' })
    writes.push({ ref: doc(to, d.ref.path), data, bytes: sizeOf(data) })
  }
  for (const kind of EXPORT_COLLECTIONS) {
    const snap = await getDocsFromCache(collection(from, 'users', LOCAL_UID, kind))
    // No other device has to learn of a purge, so tombstones stay behind.
    const live = snap.docs.filter((d) => typeof d.get('purgedAt') !== 'number')
    if (kind === 'pages') {
      const lists = await inChunks(live, (d) => getDocsFromCache(collection(from, `${d.ref.path}/versions`)))
      for (const list of lists) list.docs.forEach(add)
    }
    live.forEach(add)
  }
  for (const batch of toBatches(writes)) await commit(to, batch)
  return writes.length
}

async function countDocs(at: Firestore): Promise<number> {
  let n = 0
  for (const kind of EXPORT_COLLECTIONS) {
    const snap = await getDocsFromCache(collection(at, 'users', LOCAL_UID, kind))
    n += snap.size
    if (kind === 'pages') {
      const lists = await inChunks(snap.docs, (d) => getDocsFromCache(collection(at, `${d.ref.path}/versions`)))
      for (const list of lists) n += list.size
    }
  }
  return n
}

/** Copies the open local database into a fresh one and makes that the current one. The page must then reload. */
export async function compactLocal(): Promise<void> {
  const next = `lockin-local-${Date.now().toString(36)}`
  const to = openLocalDb(next).db
  const copied = await copyLocalData(db, to)
  // Checked before the switch: until then the old database is untouched and stays the one in use.
  if ((await countDocs(to)) !== copied) throw new Error('The copy is not complete')
  localStorage.setItem(LOCAL_DB_KEY, next)
  // Not 0: that would read as "nothing was ever written here" (see hasLocalData).
  localStorage.setItem(WRITES_KEY, '1')
}

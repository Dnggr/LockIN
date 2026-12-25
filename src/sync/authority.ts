import { getDocsFromCache, getDocsFromServer, type DocumentData, type Firestore, type Query, type QuerySnapshot } from 'firebase/firestore'
import { isLocalMode } from '../firebase/mode'
import { waitForLocalCommit } from './flushRegistry'

/** Reads where the truth is: the server, or this device when there is no account. Never a cache that may lag. */
export function readAuthority<T = DocumentData>(q: Query<T>): Promise<QuerySnapshot<T>> {
  return isLocalMode() ? getDocsFromCache(q) : getDocsFromServer(q)
}

/** Waits until a commit is final. Without an account no server will ever confirm it: on disk is final. */
export function settled(db: Firestore, commit: Promise<void>): Promise<void> {
  if (!isLocalMode()) return commit
  commit.catch((err) => console.error('Local write failed', err))
  return waitForLocalCommit(db)
}

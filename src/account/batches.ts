import { writeBatch, type DocumentData, type DocumentReference, type Firestore } from 'firebase/firestore'
import { settled } from '../sync/authority'

export interface Write { ref: DocumentReference; data: DocumentData; bytes: number }

/** Firestore refuses a document over 1 MiB, a commit over 10 MiB, and is slow with more than 500 writes. */
export const MAX_DOC_BYTES = 1_000_000
const MAX_BATCH_BYTES = 5_000_000
const MAX_BATCH_WRITES = 400

export const sizeOf = (data: unknown): number => new TextEncoder().encode(JSON.stringify(data)).length

/** Splits writes into commits, in order. */
export function toBatches(writes: Write[]): Write[][] {
  const out: Write[][] = []
  let bytes = 0
  for (const w of writes) {
    const last = out[out.length - 1]
    if (!last || last.length >= MAX_BATCH_WRITES || bytes + w.bytes > MAX_BATCH_BYTES) {
      out.push([w])
      bytes = w.bytes
    } else {
      last.push(w)
      bytes += w.bytes
    }
  }
  return out
}

/** Built at each call: a committed batch cannot be committed again. */
export function commit(db: Firestore, writes: Write[]): Promise<void> {
  const batch = writeBatch(db)
  for (const { ref, data } of writes) batch.set(ref, data)
  return settled(db, batch.commit())
}

import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app'
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword } from 'firebase/auth'
import {
  connectFirestoreEmulator,
  initializeFirestore,
  memoryLocalCache,
  memoryLruGarbageCollector,
  terminate,
  type Firestore,
} from 'firebase/firestore'
import type { RepoCtx } from '../../src/notes/pagesRepo'

export interface Device {
  app: FirebaseApp
  db: Firestore
  uid: string
  ctx: RepoCtx
  /** Resolves when every op passed to ctx.run (also ones queued meanwhile) has settled; rejects if one failed. */
  flush: () => Promise<unknown>
}

let appSeq = 0
const devices: Device[] = []
const PASSWORD = 'password123'

export function uniqueEmail(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}@test.lockin`
}

/** A named Firebase app signed in as `email` (created if `create`). */
export async function openDevice(email: string, create: boolean): Promise<Device> {
  const app = initializeApp({ projectId: 'demo-lockin', apiKey: 'demo-key' }, `device-${++appSeq}-${Date.now()}`)
  const auth = getAuth(app)
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  const cred = create
    ? await createUserWithEmailAndPassword(auth, email, PASSWORD)
    : await signInWithEmailAndPassword(auth, email, PASSWORD)
  const db = initializeFirestore(app, {
    localCache: memoryLocalCache({ garbageCollector: memoryLruGarbageCollector() }),
  })
  connectFirestoreEmulator(db, '127.0.0.1', 8080)
  const ops: Promise<unknown>[] = []
  const ctx: RepoCtx = {
    db,
    uid: cred.user.uid,
    run: (op) => {
      ops.push(op()) // synchronous start, like SyncTracker.run
    },
  }
  // Also waits for ops queued by an op while waiting (the prune queues one op per delete).
  const flush = async () => {
    for (let n = -1; n !== ops.length; ) {
      n = ops.length
      await Promise.all(ops)
    }
  }
  const device: Device = { app, db, uid: cred.user.uid, ctx, flush }
  devices.push(device)
  return device
}

export async function closeAllDevices(): Promise<void> {
  const all = devices.splice(0)
  for (const d of all) {
    await terminate(d.db)
    await deleteApp(d.app)
  }
}

export async function waitFor(predicate: () => boolean | Promise<boolean>, ms = 10000, label = 'condition'): Promise<void> {
  const end = Date.now() + ms
  for (;;) {
    if (await predicate()) return
    if (Date.now() > end) throw new Error(`waitFor timed out: ${label}`)
    await new Promise((r) => setTimeout(r, 50))
  }
}

export function memoryStorage(): Storage {
  const m = new Map<string, string>()
  return {
    get length() {
      return m.size
    },
    clear: () => m.clear(),
    getItem: (k) => (m.has(k) ? (m.get(k) as string) : null),
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  }
}

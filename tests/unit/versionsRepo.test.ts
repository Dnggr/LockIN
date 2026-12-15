import { describe, expect, it, vi } from 'vitest'

// Twelve stored copies: the prune must delete the two oldest.
const stored = vi.hoisted(() =>
  Array.from({ length: 12 }, (_, i) => ({
    id: `v${i}`,
    ref: { id: `v${i}` },
    get: (field: string) => (field === 'savedAt' ? i : null),
  })),
)
vi.mock('firebase/firestore', () => ({
  Timestamp: class {},
  collection: vi.fn(() => ({})),
  doc: vi.fn(() => ({ id: 'new' })),
  serverTimestamp: vi.fn(),
  setDoc: vi.fn(() => Promise.resolve()),
  getDocs: vi.fn(() => Promise.resolve({ docs: stored })),
  deleteDoc: vi.fn(() => Promise.resolve()),
}))

import { deleteDoc } from 'firebase/firestore'
import type { RepoCtx } from '../../src/notes/pagesRepo'
import { saveVersion } from '../../src/notes/versionsRepo'

describe('saveVersion prune', () => {
  it('starts the deletes before a run call returns, so the tracker waits for them', async () => {
    const ops: Promise<unknown>[] = []
    // SyncTracker.run starts the op, then snapshots pending writes. Record how many deletes it would see.
    const deletesSeenByRun: number[] = []
    const ctx = {
      db: {},
      uid: 'u1',
      run: (op: () => Promise<unknown>) => {
        ops.push(op())
        deletesSeenByRun.push(vi.mocked(deleteDoc).mock.calls.length)
      },
    } as unknown as RepoCtx
    saveVersion(ctx, 'p1', 'text', 'Device')
    for (let n = 0; n !== ops.length; ) {
      n = ops.length
      await Promise.all(ops)
    }
    expect(vi.mocked(deleteDoc).mock.calls.map((c) => (c[0] as { id: string }).id).sort()).toEqual(['v0', 'v1'])
    // copy write, prune read, then one run per delete, each started inside its own run
    expect(deletesSeenByRun).toEqual([0, 0, 1, 2])
  })
})

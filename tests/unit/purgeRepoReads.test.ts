import { describe, expect, it, vi } from 'vitest'

const reads: string[] = []
const committed: string[][] = []
const mk = (id: string, data: Record<string, unknown>) => ({ id, ref: { id }, get: (f: string) => data[f] })
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...p: string[]) => ({ path: p.join('/') }),
  doc: (_c: unknown, id: string) => ({ id }),
  getDoc: vi.fn(), getDocs: vi.fn(),
  query: (c: { path: string }, w: { v: string }) => ({ path: c.path, w }),
  where: (_f: string, _o: string, v: string) => ({ v }),
  serverTimestamp: () => 'ts',
  Timestamp: class { ms: number; constructor(ms: number) { this.ms = ms } toMillis() { return this.ms } },
  writeBatch: () => { const ids: string[] = []; return { set: (r: { id: string }) => ids.push(r.id), delete: vi.fn(), commit: async () => { committed.push(ids) } } },
  getDocsFromServer: async (q: { path: string; w?: { v: string } }) => {
    if (q.path.endsWith('hoursLogs')) {
      const Timestamp = (await import('firebase/firestore')).Timestamp as unknown as new (ms: number) => object
      return { docs: [mk('L', { deletedAt: 1, syncedAt: new Timestamp(1) })] }
    }
    if (q.path.endsWith('hoursEntries')) {
      if (typeof q.w?.v === 'string') reads.push(q.w.v)
      // First read: e1 (trashed). A later read would also see e2, created meanwhile.
      return { docs: reads.length <= 1 ? [mk('e1', { deletedAt: 1 })] : [mk('e1', { deletedAt: 1 }), mk('e2', { deletedAt: null })] }
    }
    return { docs: [] }
  },
}))

import { purgeExpired } from '../../src/trash/purgeRepo'

describe('purgeExpired OJT log', () => {
  it('reads a log\'s entries once and never tombstones an entry that read did not see', async () => {
    const n = await purgeExpired({ db: {}, uid: 'u', run: vi.fn() } as never, 10 ** 12)
    expect(reads).toEqual(['L'])
    expect(committed.flat()).toEqual(['e1', 'L'])
    expect(n).toBe(2)
  })
})

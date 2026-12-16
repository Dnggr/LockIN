import { beforeEach, describe, expect, it, vi } from 'vitest'

const batches: { deletes: unknown[]; commit: ReturnType<typeof vi.fn> }[] = []
const docsByPath: Record<string, string[]> = {}
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...path: string[]) => ({ path: path.join('/') }),
  getDocs: async (c: { path: string }) => ({ docs: (docsByPath[c.path] ?? []).map((id) => ({ id, ref: `${c.path}/${id}` })) }),
  writeBatch: () => {
    const b = { deletes: [] as unknown[], delete: (r: unknown) => void b.deletes.push(r), commit: vi.fn(async () => {}) }
    batches.push(b)
    return b
  },
}))

import { deleteAccount } from '../../src/account/deleteAccount'

const NOW = Date.UTC(2026, 11, 16, 12)
const ctx = { db: {} as never, uid: 'u1', run: () => {} }
const mk = (over: Partial<Parameters<typeof deleteAccount>[0]> = {}) => ({
  ctx,
  online: () => true,
  authTime: async () => NOW - 60_000,
  deleteUser: vi.fn(async () => {}),
  signOut: vi.fn(async () => {}),
  now: NOW,
  ...over,
})

beforeEach(() => {
  batches.length = 0
  for (const k of Object.keys(docsByPath)) delete docsByPath[k]
})

describe('deleteAccount', () => {
  it('offline: deletes nothing', async () => {
    const d = mk({ online: () => false })
    expect(await deleteAccount(d)).toBe('offline')
    expect(batches).toHaveLength(0)
    expect(d.deleteUser).not.toHaveBeenCalled()
    expect(d.signOut).not.toHaveBeenCalled()
  })

  it('stale login (6 min): deletes nothing', async () => {
    const d = mk({ authTime: async () => NOW - 6 * 60_000 })
    expect(await deleteAccount(d)).toBe('relogin')
    expect(batches).toHaveLength(0)
    expect(d.deleteUser).not.toHaveBeenCalled()
  })

  it('unreadable authTime counts as stale', async () => {
    const d = mk({ authTime: async () => NaN })
    expect(await deleteAccount(d)).toBe('relogin')
    expect(batches).toHaveLength(0)
  })

  it('deletes versions first, every collection, then the user, then signs out', async () => {
    docsByPath['users/u1/pages'] = ['p1']
    docsByPath['users/u1/pages/p1/versions'] = ['v1', 'v2']
    docsByPath['users/u1/tasks'] = ['t1']
    docsByPath['users/u1/health'] = ['2026-12-16']
    docsByPath['users/u1/settings'] = ['prefs']
    const order: string[] = []
    const d = mk({ deleteUser: vi.fn(async () => void order.push('user')), signOut: vi.fn(async () => void order.push('out')) })
    expect(await deleteAccount(d)).toBe('done')
    const all = batches.flatMap((b) => b.deletes as string[])
    expect(all).toEqual([
      'users/u1/pages/p1/versions/v1',
      'users/u1/pages/p1/versions/v2',
      'users/u1/pages/p1',
      'users/u1/tasks/t1',
      'users/u1/health/2026-12-16',
      'users/u1/settings/prefs',
    ])
    expect(order).toEqual(['user', 'out'])
  })

  it('batches of at most 400', async () => {
    docsByPath['users/u1/tasks'] = Array.from({ length: 850 }, (_, i) => `t${i}`)
    await deleteAccount(mk())
    expect(batches.map((b) => b.deletes.length)).toEqual([400, 400, 50])
  })

  it('deleteUser failing returns relogin and does not sign out', async () => {
    const d = mk({ deleteUser: vi.fn(async () => { throw new Error('auth/requires-recent-login') }) })
    expect(await deleteAccount(d)).toBe('relogin')
    expect(d.signOut).not.toHaveBeenCalled()
  })
})

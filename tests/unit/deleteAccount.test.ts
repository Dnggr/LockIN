import { beforeEach, describe, expect, it, vi } from 'vitest'

const batches: { deletes: unknown[]; commit: ReturnType<typeof vi.fn> }[] = []
const docsByPath: Record<string, string[]> = {}
/** What each server listing round returns, by round index; falls back to docsByPath. Deleted docs vanish. */
let unreachable = false
const deletedRefs = new Set<string>()
let commitHangs = false
let afterCommit: (() => void) | null = null
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...path: string[]) => ({ path: path.join('/') }),
  getDocsFromServer: async (c: { path: string }) => {
    if (unreachable) throw new Error('unavailable')
    return { docs: (docsByPath[c.path] ?? []).filter((id) => !deletedRefs.has(`${c.path}/${id}`)).map((id) => ({ id, ref: `${c.path}/${id}` })) }
  },
  writeBatch: () => {
    const b = {
      deletes: [] as unknown[],
      delete: (r: unknown) => void b.deletes.push(r),
      commit: vi.fn(() => (commitHangs ? new Promise<void>(() => {}) : Promise.resolve().then(() => { b.deletes.forEach((r) => deletedRefs.add(r as string)); afterCommit?.() }))),
    }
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
  unreachable = false
  commitHangs = false
  afterCommit = null
  deletedRefs.clear()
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

  it('server unreachable: nothing deleted, deleteUser not called', async () => {
    docsByPath['users/u1/tasks'] = ['t1']
    unreachable = true
    const d = mk()
    expect(await deleteAccount(d)).toBe('failed')
    expect(batches).toHaveLength(0)
    expect(d.deleteUser).not.toHaveBeenCalled()
  })

  it('a doc that appears between rounds is deleted before deleteUser', async () => {
    docsByPath['users/u1/tasks'] = ['t1']
    afterCommit = () => {
      docsByPath['users/u1/tasks'] = ['t1', 't2']
      afterCommit = null
    }
    const seen: string[] = []
    const d = mk({ deleteUser: vi.fn(async () => void seen.push(...batches.flatMap((b) => b.deletes as string[]))) })
    expect(await deleteAccount(d)).toBe('done')
    expect(seen).toEqual(['users/u1/tasks/t1', 'users/u1/tasks/t2'])
  })

  it('a commit that hangs fails after the timeout', async () => {
    docsByPath['users/u1/tasks'] = ['t1']
    commitHangs = true
    const d = mk({ commitTimeoutMs: 20 })
    expect(await deleteAccount(d)).toBe('failed')
    expect(d.deleteUser).not.toHaveBeenCalled()
  })

  it('gives up after 5 rounds if docs keep appearing', async () => {
    let n = 0
    docsByPath['users/u1/tasks'] = ['n0']
    afterCommit = () => { docsByPath['users/u1/tasks'] = [`n${++n}`] }
    const d = mk()
    expect(await deleteAccount(d)).toBe('failed')
    expect(batches).toHaveLength(5)
    expect(d.deleteUser).not.toHaveBeenCalled()
  })

  it('prepare runs before anything is listed', async () => {
    const order: string[] = []
    const d = mk({ prepare: async () => void order.push('prepare') })
    await deleteAccount(d)
    expect(order).toEqual(['prepare'])
  })

  it('deleteUser failing with anything but requires-recent-login returns failed and does not sign out', async () => {
    const d = mk({ deleteUser: vi.fn(async () => { throw Object.assign(new Error('boom'), { code: 'auth/network-request-failed' }) }) })
    expect(await deleteAccount(d)).toBe('failed')
    expect(d.signOut).not.toHaveBeenCalled()
  })

  it('deleteUser failing returns relogin and does not sign out', async () => {
    const d = mk({ deleteUser: vi.fn(async () => { throw Object.assign(new Error('x'), { code: 'auth/requires-recent-login' }) }) })
    expect(await deleteAccount(d)).toBe('relogin')
    expect(d.signOut).not.toHaveBeenCalled()
  })
})

import { describe, it, expect, beforeEach } from 'vitest'
import { Timestamp } from 'firebase/firestore'
import { createSyncCursor } from '../../src/sync/syncCursor'

beforeEach(() => localStorage.clear())

describe('syncCursor', () => {
  it('is millis 0 initially', () => {
    expect(createSyncCursor(localStorage, 'a').get().toMillis()).toBe(0)
  })
  it('advance only moves forward', () => {
    const c = createSyncCursor(localStorage, 'a')
    c.advance(Timestamp.fromMillis(2000))
    c.advance(Timestamp.fromMillis(1000))
    expect(c.get().toMillis()).toBe(2000)
    expect(localStorage.getItem('lockin.cursor.a.pages')).toBe('2000')
  })
  it('separate uids do not share; clear resets', () => {
    const a = createSyncCursor(localStorage, 'a')
    const b = createSyncCursor(localStorage, 'b')
    a.advance(Timestamp.fromMillis(5))
    expect(b.get().toMillis()).toBe(0)
    a.clear()
    expect(a.get().toMillis()).toBe(0)
  })
  it('keys the cursor per collection; default stays pages', () => {
    const t = createSyncCursor(localStorage, 'u1', 'tasks')
    t.advance(Timestamp.fromMillis(7))
    expect(localStorage.getItem('lockin.cursor.u1.tasks')).toBe('7')
    expect(localStorage.getItem('lockin.cursor.u1.pages')).toBeNull()
    createSyncCursor(localStorage, 'u1').advance(Timestamp.fromMillis(3))
    expect(localStorage.getItem('lockin.cursor.u1.pages')).toBe('3')
    expect(t.get().toMillis()).toBe(7)
  })
})

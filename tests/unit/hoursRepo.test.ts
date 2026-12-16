import { describe, expect, it, vi } from 'vitest'

vi.mock('../../src/firebase/app', () => ({ db: {} }))

import { toEntry } from '../../src/templates/hoursRepo'

const snap = (data: Record<string, unknown>) => ({ id: 'e1', data: () => data }) as never

describe('toEntry', () => {
  it('keeps an integer breakMin from 0 to 600', () => {
    expect(toEntry(snap({ breakMin: 45 })).breakMin).toBe(45)
    expect(toEntry(snap({ breakMin: 600 })).breakMin).toBe(600)
  })
  it('reads anything else as 0', () => {
    for (const v of [-5, 601, 1.5, NaN, Infinity, '30', null]) expect(toEntry(snap({ breakMin: v })).breakMin).toBe(0)
  })
})

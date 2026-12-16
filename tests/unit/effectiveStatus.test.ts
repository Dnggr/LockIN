import { describe, expect, it } from 'vitest'
import { effectiveStatus } from '../../src/sync/SyncBadge'

describe('effectiveStatus', () => {
  it('shows Offline instead of Synced while auth is failing', () => {
    expect(effectiveStatus({ kind: 'synced' }, true)).toEqual({ kind: 'offline' })
    expect(effectiveStatus({ kind: 'saving' }, true)).toEqual({ kind: 'offline' })
    expect(effectiveStatus({ kind: 'error', message: 'm' }, true)).toEqual({ kind: 'offline' })
  })
  it('passes the status through otherwise', () => {
    expect(effectiveStatus({ kind: 'synced' }, false)).toEqual({ kind: 'synced' })
  })
})

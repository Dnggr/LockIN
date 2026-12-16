import { afterEach, describe, expect, it, vi } from 'vitest'

const cap = vi.hoisted(() => ({ platform: 'web' }))
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => cap.platform } }))

import { getPlatform } from '../../src/platform'

describe('getPlatform', () => {
  afterEach(() => { delete window.lockin; cap.platform = 'web' })

  it('is android inside the Capacitor Android shell, so Firestore takes the forceOwnership path', () => {
    cap.platform = 'android'
    expect(getPlatform()).toBe('android')
    expect(getPlatform() === 'web').toBe(false) // app.ts: forceOwnership unless 'web'
  })

  it('is electron when the preload bridge exists', () => {
    window.lockin = {} as typeof window.lockin
    expect(getPlatform()).toBe('electron')
  })

  it('is web otherwise', () => {
    expect(getPlatform()).toBe('web')
  })
})

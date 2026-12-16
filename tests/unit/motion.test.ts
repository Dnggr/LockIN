import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyMotion, getMotion, initMotion, MOTION_KEY, setMotion } from '../../src/ui/motion'

function mockReduced(matches: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: matches && q.includes('reduce'), addEventListener() {}, removeEventListener() {} }))
}

beforeEach(() => {
  localStorage.clear()
  delete document.documentElement.dataset.motion
})
afterEach(() => vi.unstubAllGlobals())

describe('motion', () => {
  it('defaults to on', () => {
    mockReduced(false)
    expect(getMotion()).toBe('on')
  })
  it('defaults to reduced when the OS prefers reduced motion', () => {
    mockReduced(true)
    expect(getMotion()).toBe('reduced')
  })
  it('a stored choice beats the OS preference, junk is ignored', () => {
    mockReduced(true)
    setMotion('on')
    expect(getMotion()).toBe('on')
    localStorage.setItem(MOTION_KEY, 'junk')
    expect(getMotion()).toBe('reduced')
  })
  it('persists and sets the dataset value', () => {
    mockReduced(false)
    setMotion('off')
    expect(localStorage.getItem('lockin.motion')).toBe('off')
    expect(document.documentElement.dataset.motion).toBe('off')
    applyMotion('reduced')
    expect(document.documentElement.dataset.motion).toBe('reduced')
  })
  it('initMotion applies the stored or default value', () => {
    mockReduced(false)
    initMotion()
    expect(document.documentElement.dataset.motion).toBe('on')
  })
})

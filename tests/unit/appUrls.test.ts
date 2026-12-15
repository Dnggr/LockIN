// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { isAppUrl, resolveAppFile } from '../../electron/appUrls'

describe('isAppUrl', () => {
  it('accepts the app origin', () => {
    expect(isAppUrl('app://lockin/index.html')).toBe(true)
  })
  it('accepts only the exact dev server origin', () => {
    const dev = 'http://localhost:5173'
    expect(isAppUrl('http://localhost:5173/notes', dev)).toBe(true)
    expect(isAppUrl('http://localhost:51730/x', dev)).toBe(false)
    expect(isAppUrl('http://localhost:5173.evil.com/x', dev)).toBe(false)
  })
  it('rejects the dev server when none is set, and invalid URLs', () => {
    expect(isAppUrl('http://localhost:5173/')).toBe(false)
    expect(isAppUrl('not a url', 'http://localhost:5173')).toBe(false)
    expect(isAppUrl('http://localhost:5173/', 'garbage')).toBe(false)
  })
})

describe('resolveAppFile', () => {
  const dist = '/opt/app/dist'
  it('maps / to index.html and paths into dist', () => {
    expect(resolveAppFile('app://lockin/', dist)).toEqual({ status: 200, file: '/opt/app/dist/index.html' })
    expect(resolveAppFile('app://lockin/assets/a.js', dist)).toEqual({
      status: 200,
      file: '/opt/app/dist/assets/a.js',
    })
  })
  it('returns 400 for a malformed percent-encoding instead of throwing', () => {
    expect(resolveAppFile('app://lockin/%E0%A4%A', dist)).toEqual({ status: 400 })
  })
  it('returns 403 for traversal and 404 for another host', () => {
    expect(resolveAppFile('app://lockin/..%2f..%2fetc/passwd', dist)).toEqual({ status: 403 })
    expect(resolveAppFile('app://evil/index.html', dist)).toEqual({ status: 404 })
  })
})

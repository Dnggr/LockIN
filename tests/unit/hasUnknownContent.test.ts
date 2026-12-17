import { describe, expect, it } from 'vitest'
import { hasUnknownContent } from '../../src/notes/noteExtensions'

describe('hasUnknownContent', () => {
  it('plain text and malformed JSON are readable, not "newer"', () => {
    expect(hasUnknownContent('just some text')).toBe(false)
    expect(hasUnknownContent('{"type":"doc"')).toBe(false)
  })
  it('valid JSON with an unknown node is newer', () => {
    expect(hasUnknownContent('{"type":"doc","content":[{"type":"futureThing"}]}')).toBe(true)
  })
  it('a normal doc and empty content are fine', () => {
    expect(hasUnknownContent('')).toBe(false)
    expect(hasUnknownContent('{"type":"doc","content":[{"type":"paragraph"}]}')).toBe(false)
  })
})

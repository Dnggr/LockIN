import { describe, expect, it } from 'vitest'
import { linkLine, sharedTitle } from '../../src/layout/addShared'

const link = (href: string) => ({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] })
const t = (text: string) => ({ type: 'text', text })

describe('linkLine', () => {
  it('links addresses, without the punctuation after them', () => {
    expect(linkLine('See https://a.com/x?y=1, and (https://b.com).').content).toEqual([t('See '), link('https://a.com/x?y=1'), t(', and ('), link('https://b.com'), t(').')])
    expect(linkLine('https://en.wikipedia.org/wiki/A_(b)').content).toEqual([link('https://en.wikipedia.org/wiki/A_(b)')])
  })
  it('leaves other text alone, and an empty line empty', () => {
    expect(linkLine('javascript:alert(1)').content).toEqual([t('javascript:alert(1)')])
    expect(linkLine('')).toEqual({ type: 'paragraph' })
  })
})

describe('sharedTitle', () => {
  const title = (o: object) => sharedTitle({ title: '', text: '', pictures: [], ...o })
  it('takes the best name there is', () => {
    expect(title({ title: ' A  page\n', text: 'x' })).toBe('A page')
    expect(title({ text: '\nFirst line https://a.com\nsecond' })).toBe('First line')
    expect(title({ text: 'https://www.example.com/a' })).toBe('example.com')
    expect(title({ pictures: ['a'] })).toBe('Shared picture')
    expect(title({ pictures: ['a', 'b'] })).toBe('Shared pictures')
    expect(title({})).toBe('Shared note')
  })
  it('cuts a long line at a word', () => {
    const s = title({ text: 'word '.repeat(40) })
    expect(s).toMatch(/^(word )+word…$/)
    expect(s.length).toBeLessThanOrEqual(81)
  })
})

import { describe, expect, it } from 'vitest'
import { versionSummary } from '../../src/notes/versionSummary'

const doc = (...lines: string[]) =>
  JSON.stringify({ type: 'doc', content: lines.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) })

describe('versionSummary', () => {
  it('says Empty note for a note with no text', () => {
    expect(versionSummary(doc(), undefined)).toBe('Empty note')
    expect(versionSummary(doc('   '), doc('old'))).toBe('Empty note')
    expect(versionSummary('', doc('old'))).toBe('Empty note')
  })

  it('treats invalid JSON as an empty note', () => {
    expect(versionSummary('not json', undefined)).toBe('Empty note')
    expect(versionSummary('{', doc('x'))).toBe('Empty note')
  })

  it('shows the first line when there is no older version', () => {
    expect(versionSummary(doc('first line', 'second'), undefined)).toBe('first line')
  })

  it('says Added with the first new line when only lines were added', () => {
    expect(versionSummary(doc('shared', 'brand new', 'more new'), doc('shared'))).toBe('Added: brand new')
  })

  it('says Removed with the first removed line when only lines were removed', () => {
    expect(versionSummary(doc('shared'), doc('shared', 'gone one', 'gone two'))).toBe('Removed: gone one')
  })

  it('says Changed with the first added line when lines were both added and removed', () => {
    expect(versionSummary(doc('shared', 'new text'), doc('shared', 'old text'))).toBe('Changed: new text')
  })

  it('starts at the word where a long line changed', () => {
    const base = 'Goals for this month: finish the onboarding docs.'
    expect(versionSummary(doc(`${base} Also book lunch.`), doc(base))).toBe('Changed: …Also book lunch.')
    expect(versionSummary(doc('Goals for this month: finish the report.'), doc(base))).toBe('Changed: …report.')
    expect(versionSummary(doc(base), doc(`${base} Also book lunch.`))).toBe('Removed: …Also book lunch.')
  })

  it('says Formatting or order only when the same lines are present', () => {
    expect(versionSummary(doc('b', 'a'), doc('a', 'b'))).toBe('Formatting or order only')
    expect(versionSummary(doc('a'), doc('a'))).toBe('Formatting or order only')
  })

  it('counts duplicate lines: an extra copy of a line is an addition', () => {
    expect(versionSummary(doc('x', 'x'), doc('x'))).toBe('Added: x')
    expect(versionSummary(doc('x'), doc('x', 'x'))).toBe('Removed: x')
  })

  it('ignores blank lines and surrounding spaces when comparing', () => {
    expect(versionSummary(doc('  a  ', '', 'b'), doc('a', 'b'))).toBe('Formatting or order only')
  })

  it('treats an unreadable or empty older version as having no lines', () => {
    expect(versionSummary(doc('hello'), 'garbage')).toBe('Added: hello')
    expect(versionSummary(doc('hello'), '')).toBe('Added: hello')
  })

  it('keeps blocks on separate lines, including list items', () => {
    const list = JSON.stringify({
      type: 'doc',
      content: [{ type: 'bulletList', content: [
        { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'milk' }] }] },
        { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'eggs' }] }] },
      ] }],
    })
    expect(versionSummary(list, doc('milk'))).toBe('Added: eggs')
  })

  it('shows the title of a linked note through titleOf', () => {
    const link = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'noteLink', attrs: { pageId: 'p2' } }] }] })
    expect(versionSummary(link, undefined, (id) => (id === 'p2' ? 'Target' : null))).toBe('Target')
  })

  it('truncates the line to 200 characters', () => {
    const long = 'a'.repeat(300)
    expect(versionSummary(doc(long), undefined)).toBe('a'.repeat(200))
    expect(versionSummary(doc(long), doc('b'))).toBe(`Changed: ${'a'.repeat(200)}`)
  })
})

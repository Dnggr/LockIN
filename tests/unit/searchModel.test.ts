import { describe, expect, it } from 'vitest'
import { plainText, searchCacheSize, searchPages, searchTasks } from '../../src/notes/searchModel'
import type { Page } from '../../src/notes/pageModel'

const doc = (...paras: string[]) =>
  JSON.stringify({ type: 'doc', content: paras.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) })
const page = (id: string, patch: Partial<Page> = {}): Page => ({
  id, title: id, content: '', parentId: null, order: 0, updatedAt: 0, syncedAt: null, deletedAt: null, ...patch,
})

describe('plainText', () => {
  it('joins blocks with line breaks', () => {
    expect(plainText(doc('one', 'two'))).toBe('one\ntwo')
  })
  it('returns empty for invalid or empty content', () => {
    expect(plainText('')).toBe('')
    expect(plainText('{not json')).toBe('')
    expect(plainText('null')).toBe('')
    expect(plainText('42')).toBe('')
  })
})

describe('searchPages', () => {
  it('is case and accent insensitive', () => {
    expect(searchPages([page('a', { title: 'Café' })], 'CAFE').map((h) => h.id)).toEqual(['a'])
    expect(searchPages([page('a', { title: 'Cafe' })], 'café').map((h) => h.id)).toEqual(['a'])
  })
  it('needs every word to match', () => {
    const pages = [page('a', { title: 'red apple' }), page('b', { title: 'red car' })]
    expect(searchPages(pages, 'red apple').map((h) => h.id)).toEqual(['a'])
    expect(searchPages(pages, 'apple  red').map((h) => h.id)).toEqual(['a'])
  })
  it('lists title matches before text matches, newest first inside each group', () => {
    const pages = [
      page('text-old', { title: 'x', content: doc('needle here'), updatedAt: 1 }),
      page('text-new', { title: 'y', content: doc('needle there'), updatedAt: 5 }),
      page('title-old', { title: 'needle', updatedAt: 2 }),
      page('title-new', { title: 'a needle', updatedAt: 4 }),
    ]
    const hits = searchPages(pages, 'needle')
    expect(hits.map((h) => h.id)).toEqual(['title-new', 'title-old', 'text-new', 'text-old'])
    expect(hits.map((h) => h.titleMatch)).toEqual([true, true, false, false])
  })
  it('excludes trashed notes', () => {
    expect(searchPages([page('a', { title: 'gone', deletedAt: 5 })], 'gone')).toEqual([])
  })
  it('finds a page with invalid or empty content by title and never throws', () => {
    const pages = [page('a', { title: 'Broken', content: '{oops' }), page('b', { title: 'Broken too', content: '' })]
    expect(searchPages(pages, 'broken').map((h) => h.id).sort()).toEqual(['a', 'b'])
  })
  it('snippet contains the match, trimmed to about 80 chars', () => {
    const long = `${'lorem '.repeat(40)}needle${' ipsum'.repeat(40)}`
    const [hit] = searchPages([page('a', { title: 'x', content: doc(long) })], 'needle')
    expect(hit.snippet).toContain('needle')
    expect(hit.snippet.length).toBeLessThanOrEqual(90)
  })
  it('snippet keeps its original accents', () => {
    const [hit] = searchPages([page('a', { title: 'x', content: doc('un grand Café ouvert') })], 'cafe')
    expect(hit.snippet).toContain('Café')
  })
  it('caps results at the limit', () => {
    const pages = Array.from({ length: 50 }, (_, i) => page(`p${i}`, { title: 'note' }))
    expect(searchPages(pages, 'note')).toHaveLength(30)
    expect(searchPages(pages, 'note', 5)).toHaveLength(5)
  })
  it('sees edits to a note with the same id', () => {
    const before = [page('a', { title: 'x', content: doc('alpha'), updatedAt: 1 })]
    expect(searchPages(before, 'beta')).toEqual([])
    const after = [page('a', { title: 'x', content: doc('beta'), updatedAt: 2 })]
    expect(searchPages(after, 'beta').map((h) => h.id)).toEqual(['a'])
  })
  it('returns nothing for an empty query', () => {
    expect(searchPages([page('a')], '   ')).toEqual([])
  })
  it('drops cached text of notes that are no longer in the list', () => {
    searchPages([page('c1', { content: doc('x') }), page('c2', { content: doc('y') })], 'x')
    searchPages([page('c1', { content: doc('x') })], 'x')
    expect(searchCacheSize()).toBe(1)
  })
})

describe('searchTasks', () => {
  const t = (id: string, title: string, notes = '', patch: object = {}) => ({ id, title, notes, status: 'open' as const, deletedAt: null, ...patch })
  it('needs every word, in any order and without accents, in the title or the notes', () => {
    const tasks = [t('a', 'Book the café for Sam'), t('b', 'Call Sam', 'about the Cafe on Main street'), t('c', 'Call'), t('d', 'Sam cafe', '', { deletedAt: 1 })]
    expect(searchTasks(tasks, 'sam cafe', 5).map((h) => [h.id, h.snippet])).toEqual([['a', ''], ['b', 'about the Cafe on Main street']])
    expect(searchTasks(tasks, '  ', 5)).toEqual([])
  })
  it('finds a task by a subtask', () => {
    const tasks = [t('a', 'Trip', 'Cebu', { subtasks: { x: { title: 'Book the ferry', done: false, order: 1 } } })]
    expect(searchTasks(tasks, 'ferry trip', 5).map((h) => h.snippet)).toEqual(['Book the ferry Cebu'])
  })
  it('puts titles before notes and open before done, also when only a few are shown', () => {
    const tasks = [t('n', 'x', 'rent'), t('d', 'rent', '', { status: 'done' }), t('o', 'Rent')]
    expect(searchTasks(tasks, 'rent', 2).map((h) => h.id)).toEqual(['o', 'd'])
  })
})

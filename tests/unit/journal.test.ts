import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/notes/pagesRepo', () => ({ createPage: vi.fn(), savePage: vi.fn() }))

import { isInJournal, journalContent, journalTitle, openJournal, resetJournalGuard, resolveJournalTemplate } from '../../src/journal/journal'
import { createPage, savePage } from '../../src/notes/pagesRepo'
import { BUILTIN_NOTE_TEMPLATES, type NoteTemplate } from '../../src/templates/noteTemplates'
import type { Page } from '../../src/notes/pageModel'

const page = (id: string, p: Partial<Page> = {}): Page => ({ id, title: id, content: '', parentId: null, order: 1000, updatedAt: 0, syncedAt: null, deletedAt: null, ...p })
const ctx = { db: {}, uid: 'u', run: vi.fn() } as never
const T = 'Journal — Wed, Dec 16, 2026'
const own = (id: string, content: string, deletedAt: number | null = null): NoteTemplate => ({ id, name: id, content, createdAt: 1, deletedAt })

beforeEach(() => {
  vi.clearAllMocks()
  resetJournalGuard()
  let n = 0
  vi.mocked(createPage).mockImplementation(() => `new${++n}`)
})

describe('journalTitle', () => {
  it('uses the weekday, month, day and year', () => {
    expect(journalTitle('2026-12-16')).toBe(T)
    expect(journalTitle('2027-01-01')).toBe('Journal — Fri, Jan 1, 2027')
  })
})

describe('resolveJournalTemplate', () => {
  it('blank, built-in, own, and fallbacks to blank', () => {
    const b = BUILTIN_NOTE_TEMPLATES[0]
    expect(resolveJournalTemplate('blank', [])).toBe('')
    expect(resolveJournalTemplate(`builtin:${b.name}`, [])).toBe(b.content)
    expect(resolveJournalTemplate('t1', [own('t1', 'RAW [[x]]')])).toBe('RAW [[x]]')
    expect(resolveJournalTemplate('t1', [own('t1', 'x', 5)])).toBe('')
    expect(resolveJournalTemplate('gone', [])).toBe('')
    expect(resolveJournalTemplate('builtin:nope', [])).toBe('')
  })
  it('journalContent copies the raw string', () => {
    expect(journalContent('t1', [own('t1', '{"type":"doc","content":[{"type":"noteLink"}]}')])).toBe('{"type":"doc","content":[{"type":"noteLink"}]}')
  })
})

describe('openJournal', () => {
  it('finds today under any live Journal root, creating nothing', () => {
    const pages = [page('r', { title: 'Journal' }), page('n', { title: T, parentId: 'r' })]
    expect(openJournal(ctx, pages, '2026-12-16', '')).toBe('n')
    expect(createPage).not.toHaveBeenCalled()
  })
  it('finds the note under the oldest of duplicate roots', () => {
    const pages = [page('r2', { title: 'Journal', order: 2000 }), page('r1', { title: 'Journal', order: 1000 }), page('n', { title: T, parentId: 'r2' })]
    expect(openJournal(ctx, pages, '2026-12-16', '')).toBe('n')
  })
  it('creates root and note with the template content', () => {
    expect(openJournal(ctx, [page('trashed', { title: 'Journal', deletedAt: 3 })], '2026-12-16', 'CONTENT')).toBe('new2')
    expect(vi.mocked(createPage).mock.calls[0][1]).toMatchObject({ parentId: null, title: 'Journal' })
    expect(vi.mocked(createPage).mock.calls[1][1]).toMatchObject({ parentId: 'new1', title: T })
    expect(vi.mocked(savePage)).toHaveBeenCalledWith(ctx, 'new2', { content: 'CONTENT' })
  })
  it('blank content writes no content', () => {
    openJournal(ctx, [], '2026-12-16', '')
    expect(savePage).not.toHaveBeenCalled()
  })
  it('creates under an existing root', () => {
    expect(openJournal(ctx, [page('r', { title: 'Journal' })], '2026-12-16', '')).toBe('new1')
    expect(vi.mocked(createPage).mock.calls[0][1]).toMatchObject({ parentId: 'r', title: T })
  })
  it('two calls before the store catches up create one root and one note', () => {
    const a = openJournal(ctx, [], '2026-12-16', '')
    const b = openJournal(ctx, [], '2026-12-16', '')
    expect(b).toBe(a)
    expect(createPage).toHaveBeenCalledTimes(2)
  })
  it('a second day reuses the in-flight root', () => {
    openJournal(ctx, [], '2026-12-16', '')
    openJournal(ctx, [], '2026-12-17', '')
    expect(createPage).toHaveBeenCalledTimes(3)
    expect(vi.mocked(createPage).mock.calls[2][1]).toMatchObject({ parentId: 'new1' })
  })
  it('recreates when the remembered note was trashed', () => {
    const a = openJournal(ctx, [], '2026-12-16', '')
    const pages = [page('new1', { title: 'Journal' }), page(a, { title: T, parentId: 'new1', deletedAt: 9 })]
    expect(openJournal(ctx, pages, '2026-12-16', '')).not.toBe(a)
  })
})

describe('guard and purge', () => {
  it('drops a remembered note once it was seen and is now gone (purged)', () => {
    const a = openJournal(ctx, [], '2026-12-16', '')
    const seen = [page('new1', { title: 'Journal' }), page(a, { title: T, parentId: 'new1' })]
    expect(openJournal(ctx, seen, '2026-12-16', '')).toBe(a)
    vi.mocked(createPage).mockClear()
    const gone = [page('new1', { title: 'Journal' })]
    const b = openJournal(ctx, gone, '2026-12-16', '')
    expect(b).not.toBe(a)
    expect(createPage).toHaveBeenCalledTimes(1)
  })
  it('drops a remembered root that was seen and is now gone', () => {
    openJournal(ctx, [], '2026-12-16', '')
    openJournal(ctx, [page('new1', { title: 'Journal' }), page('new2', { title: T, parentId: 'new1' })], '2026-12-16', '')
    vi.mocked(createPage).mockClear()
    openJournal(ctx, [], '2026-12-17', '')
    expect(vi.mocked(createPage).mock.calls[0][1]).toMatchObject({ parentId: null, title: 'Journal' })
  })
})

describe('isInJournal', () => {
  const pages = [page('r', { title: 'Journal' }), page('n', { parentId: 'r' }), page('o'), page('tr', { title: 'Journal', deletedAt: 1 }), page('m', { parentId: 'tr' })]
  it('is true under a live Journal root only', () => {
    expect(isInJournal(pages, 'n')).toBe(true)
    expect(isInJournal(pages, 'o')).toBe(false)
    expect(isInJournal(pages, 'm')).toBe(false)
    expect(isInJournal(pages, 'zzz')).toBe(false)
    expect(isInJournal(pages, undefined)).toBe(false)
  })
})

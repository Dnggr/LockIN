import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/notes/pagesRepo', () => ({ createPage: vi.fn(), savePage: vi.fn() }))

import { findReviewNote, parseAnswers, reviewContent, reviewTitle, saveReview } from '../../src/review/reviewNote'
import { weekStats } from '../../src/review/reviewModel'
import { createPage, savePage } from '../../src/notes/pagesRepo'
import type { Page } from '../../src/notes/pageModel'

const page = (id: string, p: Partial<Page> = {}): Page => ({ id, title: id, content: '', parentId: null, order: 1000, updatedAt: 0, syncedAt: null, deletedAt: null, ...p })
const stats = weekStats({ date: '2026-12-16', today: '2026-12-16', weekStart: 1, waterGoal: 8, tasks: [], sessions: [], health: [], habits: [] })
const answers = { well: 'Shipped', notWell: 'Slept late', focus: 'Exam prep' }
const ctx = { db: {}, uid: 'u', run: vi.fn() } as never
const title = 'Weekly review — Dec 14–Dec 20'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(createPage).mockReturnValueOnce('rootId').mockReturnValueOnce('childId')
})

describe('reviewNote', () => {
  it('titles the note with the week range', () => {
    expect(reviewTitle('2026-12-14', '2026-12-20')).toBe(title)
    expect(reviewTitle('2026-12-28', '2027-01-03')).toBe('Weekly review — Dec 28–Jan 3')
  })

  it('writes the questions as headings with the answers as paragraphs', () => {
    const doc = JSON.parse(reviewContent(stats, answers))
    const flat = JSON.stringify(doc)
    expect(doc.type).toBe('doc')
    for (const q of ['What went well?', "What didn't?", 'What is the focus next week?']) expect(flat).toContain(q)
    for (const a of Object.values(answers)) expect(flat).toContain(a)
    expect(flat).not.toContain('NaN')
  })

  it('overwrites an existing week note and creates nothing', () => {
    const pages = [page('root', { title: 'Weekly reviews' }), page('wk', { title, parentId: 'root' })]
    expect(saveReview(ctx, pages, stats, answers)).toBe('wk')
    expect(createPage).not.toHaveBeenCalled()
    expect(savePage).toHaveBeenCalledTimes(1)
    expect(vi.mocked(savePage).mock.calls[0][1]).toBe('wk')
  })

  it('creates the root and the note when neither exists', () => {
    const pages = [page('trashedRoot', { title: 'Weekly reviews', deletedAt: 5 })]
    expect(saveReview(ctx, pages, stats, answers)).toBe('childId')
    expect(createPage).toHaveBeenCalledTimes(2)
    expect(vi.mocked(createPage).mock.calls[0][1]).toMatchObject({ parentId: null, title: 'Weekly reviews' })
    expect(vi.mocked(createPage).mock.calls[1][1]).toMatchObject({ parentId: 'rootId', title })
    expect(savePage).toHaveBeenCalledTimes(1)
    expect(vi.mocked(savePage).mock.calls[0][1]).toBe('childId')
  })

  it('findReviewNote finds the live week note, or null', () => {
    const pages = [page('r', { title: 'Weekly reviews' }), page('w', { title, parentId: 'r' })]
    expect(findReviewNote(pages, stats)?.id).toBe('w')
    expect(findReviewNote([], stats)).toBeNull()
    expect(findReviewNote([page('r', { title: 'Weekly reviews', deletedAt: 5 }), page('w', { title, parentId: 'r' })], stats)).toBeNull()
  })

  describe('duplicate roots', () => {
    const dupes = (): Page[] => [
      page('rB', { title: 'Weekly reviews', order: 5000 }),
      page('rA', { title: 'Weekly reviews', order: 5000 }),
      page('rOld', { title: 'Weekly reviews', order: 1000 }),
    ]
    it('findReviewNote looks under every root', () => {
      const pages = [...dupes(), page('w', { title, parentId: 'rB' })]
      expect(findReviewNote(pages, stats)?.id).toBe('w')
    })
    it('saveReview overwrites a note under any root and creates nothing', () => {
      const pages = [...dupes(), page('w', { title, parentId: 'rB' })]
      expect(saveReview(ctx, pages, stats, answers)).toBe('w')
      expect(createPage).not.toHaveBeenCalled()
    })
    it('a new note goes under the oldest root (Page has no createdAt, so the smallest order), ties by id, and no root is created', () => {
      vi.mocked(createPage).mockReset().mockReturnValueOnce('childId')
      expect(saveReview(ctx, dupes(), stats, answers)).toBe('childId')
      expect(createPage).toHaveBeenCalledTimes(1)
      expect(vi.mocked(createPage).mock.calls[0][1]).toMatchObject({ parentId: 'rOld', title })
      vi.mocked(createPage).mockReset().mockReturnValueOnce('c2')
      saveReview(ctx, dupes().filter((p) => p.id !== 'rOld'), stats, answers)
      expect(vi.mocked(createPage).mock.calls[0][1]).toMatchObject({ parentId: 'rA' })
    })
  })

  it('parseAnswers round-trips reviewContent, including multi-line and empty answers', () => {
    for (const a of [answers, { well: 'a\nb', notWell: '', focus: 'x\ny\nz' }, { well: '', notWell: '', focus: '' }])
      expect(parseAnswers(reviewContent(stats, a))).toEqual(a)
  })

  it('parseAnswers joins several paragraphs and returns null for junk', () => {
    const doc = JSON.stringify({ type: 'doc', content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'What went well?' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'one' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'two' }] },
    ] })
    expect(parseAnswers(doc)).toEqual({ well: 'one\ntwo', notWell: '', focus: '' })
    expect(parseAnswers('not json')).toBeNull()
    expect(parseAnswers('')).toBeNull()
    expect(parseAnswers(JSON.stringify({ type: 'doc', content: [] }))).toBeNull()
  })

  const T = (text: string) => ({ type: 'text', text })
  const P = (...c: unknown[]) => ({ type: 'paragraph', content: c })
  const H = (t: string) => ({ type: 'heading', attrs: { level: 2 }, content: [T(t)] })
  const li = (...c: unknown[]) => ({ type: 'listItem', content: c })
  const docOf = (...c: unknown[]) => JSON.stringify({ type: 'doc', content: c })

  it('parseAnswers keeps lists, hard breaks, tasks and quotes; ignores trailing empties', () => {
    const doc = docOf(
      H('What went well?'), P(T('ok')), { type: 'paragraph' },
      H("What didn't?"),
      P(T('late'), { type: 'hardBreak' }, T('tired')),
      { type: 'bulletList', content: [li(P(T('a')), { type: 'bulletList', content: [li(P(T('a1')))] }), li(P(T('b')))] },
      { type: 'orderedList', content: [li(P(T('x'))), li(P(T('y')))] },
      { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content: [P(T('t1'))] }, { type: 'taskItem', attrs: { checked: true }, content: [P(T('t2'))] }] },
      { type: 'blockquote', content: [P(T('quote'))] },
      { type: 'codeBlock', content: [T('code')] },
      { type: 'paragraph' },
    )
    expect(parseAnswers(doc)).toEqual({
      well: 'ok',
      notWell: 'late\ntired\n- a\n  - a1\n- b\n1. x\n2. y\n- [ ] t1\n- [x] t2\nquote\ncode',
      focus: '',
    })
  })

  it('parseAnswers never throws on malformed nodes', () => {
    expect(() => parseAnswers(JSON.stringify({ type: 'doc', content: [null, 5, { type: 'heading' }] }))).not.toThrow()
    expect(() => parseAnswers(docOf(H('What went well?'), null, 5, { type: 'paragraph', content: 'x' }, { type: 'bulletList', content: [null] }))).not.toThrow()
  })
})

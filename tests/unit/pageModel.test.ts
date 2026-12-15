import { describe, it, expect } from 'vitest'
import {
  orderBetween, contentBytes, sizeState, buildTree, descendantIds, trashRoots, type Page,
} from '../../src/notes/pageModel'

const p = (id: string, parentId: string | null = null, order = 0, deletedAt: number | null = null): Page => ({
  id, title: id, content: '', parentId, order, updatedAt: 0, syncedAt: null, deletedAt,
})
const ids = (t: { page: Page }[]) => t.map((n) => n.page.id)

describe('orderBetween', () => {
  it('handles all cases', () => {
    expect(orderBetween(null, null)).toBe(1000)
    expect(orderBetween(null, 1000)).toBe(0)
    expect(orderBetween(1000, null)).toBe(2000)
    expect(orderBetween(1000, 2000)).toBe(1500)
  })
})

describe('size', () => {
  it('counts UTF-8 bytes', () => expect(contentBytes('é')).toBe(2))
  it('sizeState thresholds', () => {
    expect(sizeState(449_999)).toBe('ok')
    expect(sizeState(450_000)).toBe('near')
    expect(sizeState(500_000)).toBe('full')
  })
})

describe('buildTree', () => {
  it('sorts by order then id and nests', () => {
    const t = buildTree([p('b', null, 1), p('a', null, 1), p('c', null, 0), p('d', 'a', 0)])
    expect(ids(t)).toEqual(['c', 'a', 'b'])
    expect(ids(t[1].children)).toEqual(['d'])
  })
  it('hides deleted pages and the subtree trashed with them', () => {
    const t = buildTree([p('a'), p('b', 'a', 0, 5), p('c', 'b', 0, 5)])
    expect(ids(t)).toEqual(['a'])
    expect(t[0].children).toEqual([])
  })
  it('a live page under a page trashed elsewhere shows at root with its own children', () => {
    const t = buildTree([p('a'), p('b', 'a', 0, 5), p('c', 'b', 1), p('d', 'c')])
    expect(ids(t)).toEqual(['a', 'c'])
    expect(t[0].children).toEqual([])
    expect(ids(t[1].children)).toEqual(['d'])
  })
  it('P deleted, C live with parentId P: C at root, P absent', () => {
    expect(ids(buildTree([p('P', null, 0, 9), p('C', 'P')]))).toEqual(['C'])
  })
  it('puts orphans at root', () => {
    expect(ids(buildTree([p('a', 'missing')]))).toEqual(['a'])
  })
  it('survives parent cycles', () => {
    const t = buildTree([p('a', 'b', 0), p('b', 'a', 1)])
    expect(ids(t)).toEqual(['a'])
    expect(ids(t[0].children)).toEqual(['b'])
    expect(t[0].children[0].children).toEqual([])
    expect(descendantIds([p('a', 'b'), p('b', 'a')], 'a').sort()).toEqual(['b'])
  })
})

describe('descendantIds', () => {
  it('returns all descendants', () => {
    expect(descendantIds([p('A'), p('B', 'A'), p('C', 'B')], 'A').sort()).toEqual(['B', 'C'])
  })
})

describe('trashRoots', () => {
  it('returns deleted pages with non-deleted parent, newest first', () => {
    const r = trashRoots([p('a', null, 0, 10), p('b', 'a', 0, 20), p('c', null, 0, 30), p('d', 'x', 0, 5), p('e')])
    expect(r.map((x) => x.id)).toEqual(['c', 'a', 'd'])
  })
})

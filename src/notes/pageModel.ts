import type { Timestamp } from 'firebase/firestore'

export interface Page {
  id: string
  title: string
  content: string
  parentId: string | null
  order: number
  updatedAt: number
  syncedAt: Timestamp | null
  deletedAt: number | null
}

export interface TreeNode {
  page: Page
  children: TreeNode[]
}

export const NOTE_LIMIT_BYTES = 500_000
export const NOTE_WARN_BYTES = 450_000

export function orderBetween(before: number | null, after: number | null): number {
  if (before === null && after === null) return 1000
  if (before === null) return (after as number) - 1000
  if (after === null) return before + 1000
  return (before + after) / 2
}

export function contentBytes(content: string): number {
  return new TextEncoder().encode(content).length
}

export function sizeState(bytes: number): 'ok' | 'near' | 'full' {
  if (bytes >= NOTE_LIMIT_BYTES) return 'full'
  if (bytes >= NOTE_WARN_BYTES) return 'near'
  return 'ok'
}

const bySibling = (a: Page, b: Page) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

function childrenIndex(pages: Page[]): Map<string, Page[]> {
  const m = new Map<string, Page[]>()
  for (const p of pages) {
    if (p.parentId === null) continue
    const list = m.get(p.parentId)
    if (list) list.push(p)
    else m.set(p.parentId, [p])
  }
  return m
}

export function buildTree(pages: Page[]): TreeNode[] {
  const byId = new Map(pages.map((p) => [p.id, p]))
  const live = pages.filter((p) => p.deletedAt === null)
  const kids = childrenIndex(live)
  const visited = new Set<string>()

  const build = (page: Page): TreeNode => {
    visited.add(page.id)
    const children = (kids.get(page.id) ?? [])
      .filter((c) => !visited.has(c.id))
      .sort(bySibling)
      .map(build)
    return { page, children }
  }

  const roots = live
    .filter((p) => p.parentId === null || !byId.has(p.parentId))
    .sort(bySibling)
    .map(build)

  // Parent cycles: unvisited live pages whose ancestor chain never hits a deleted page.
  const inDeletedBranch = (p: Page): boolean => {
    const seen = new Set<string>()
    let cur: Page | undefined = p
    while (cur && !seen.has(cur.id)) {
      if (cur.deletedAt !== null) return true
      seen.add(cur.id)
      cur = cur.parentId === null ? undefined : byId.get(cur.parentId)
    }
    return false
  }
  for (const p of [...live].sort(bySibling)) {
    if (!visited.has(p.id) && !inDeletedBranch(p)) roots.push(build(p))
  }
  return roots
}

export function descendantIds(pages: Page[], id: string): string[] {
  const kids = childrenIndex(pages)
  const seen = new Set<string>([id])
  const out: string[] = []
  const stack = [id]
  while (stack.length) {
    for (const c of kids.get(stack.pop() as string) ?? []) {
      if (seen.has(c.id)) continue
      seen.add(c.id)
      out.push(c.id)
      stack.push(c.id)
    }
  }
  return out
}

export function trashRoots(pages: Page[]): Page[] {
  const byId = new Map(pages.map((p) => [p.id, p]))
  return pages
    .filter((p) => {
      if (p.deletedAt === null) return false
      const parent = p.parentId === null ? undefined : byId.get(p.parentId)
      return !parent || parent.deletedAt === null
    })
    .sort((a, b) => (b.deletedAt as number) - (a.deletedAt as number))
}

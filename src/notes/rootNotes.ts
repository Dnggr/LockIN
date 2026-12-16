import type { Page, TreeNode } from './pageModel'

/** Live roots with this exact title, oldest first. Page has no createdAt, so the oldest is the smallest order, ties by id. */
export function namedRoots(roots: TreeNode[], title: string): TreeNode[] {
  return roots
    .filter((n) => n.page.title === title)
    .sort((a, b) => a.page.order - b.page.order || (a.page.id < b.page.id ? -1 : a.page.id > b.page.id ? 1 : 0))
}

/** A note by exact title directly under any of these roots, or null. */
export const noteUnder = (rootNodes: TreeNode[], title: string): Page | null =>
  rootNodes.flatMap((r) => r.children).find((n) => n.page.title === title)?.page ?? null

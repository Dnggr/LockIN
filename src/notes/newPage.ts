import { buildTree, orderBetween } from './pageModel'
import { createPage } from './pagesRepo'
import { usePagesStore } from './pagesStore'

/** A root page after the last one. The write is not awaited; the id is known at once. */
export function createRootPage(title?: string): string {
  const { pages, ctx } = usePagesStore.getState()
  const roots = buildTree(pages)
  const last = roots[roots.length - 1]?.page
  return createPage(ctx(), { parentId: null, order: orderBetween(last?.order ?? null, null), title })
}

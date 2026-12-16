import type { Page } from './pageModel'

function hasLinkTo(node: unknown, id: string): boolean {
  if (!node || typeof node !== 'object') return false
  const n = node as { type?: unknown; attrs?: { pageId?: unknown }; content?: unknown }
  if (n.type === 'noteLink' && n.attrs?.pageId === id) return true
  return Array.isArray(n.content) && n.content.some((c) => hasLinkTo(c, id))
}

/**
 * Live notes whose content links to `id`, newest first. A string check of the id comes before any
 * JSON parse, so most notes cost one `includes`.
 */
export function backlinksTo(pages: Page[], id: string): Page[] {
  const out: Page[] = []
  for (const p of pages) {
    if (p.id === id || p.deletedAt !== null) continue
    if (!p.content.includes(id) || !p.content.includes('"noteLink"')) continue
    let doc: unknown
    try { doc = JSON.parse(p.content) } catch { continue }
    if (hasLinkTo(doc, id)) out.push(p)
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt)
}

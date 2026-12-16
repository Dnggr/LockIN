import type { Page } from './pageModel'

export interface SearchHit { id: string; title: string; snippet: string; titleMatch: boolean }

const BLOCKS = new Set(['paragraph', 'heading', 'listItem', 'taskItem', 'blockquote', 'codeBlock', 'tableRow'])
const SNIPPET_SIDE = 40
const MISSING = 'Missing note'
/** Title of a live note by id, or null when it is trashed or gone. */
export type TitleOf = (id: string) => string | null

function collect(node: unknown, out: string[], titleOf: TitleOf): void {
  if (!node || typeof node !== 'object') return
  const n = node as { type?: unknown; text?: unknown; content?: unknown }
  if (typeof n.text === 'string') out.push(n.text)
  if (n.type === 'hardBreak') out.push('\n')
  if (n.type === 'noteLink') {
    const id = (n as { attrs?: { pageId?: unknown } }).attrs?.pageId
    out.push(typeof id === 'string' ? (titleOf(id) ?? MISSING) : MISSING)
  }
  if (Array.isArray(n.content)) {
    for (const child of n.content) collect(child, out, titleOf)
    if (typeof n.type === 'string' && BLOCKS.has(n.type)) out.push('\n')
  }
}

/** TipTap JSON → text with a line break between blocks. Invalid content gives ''. */
export function plainText(content: string, titleOf: TitleOf = () => null): string {
  if (!content) return ''
  let json: unknown
  try { json = JSON.parse(content) } catch { return '' }
  const parts: string[] = []
  collect(json, parts, titleOf)
  // Blocks nested in blocks leave runs of breaks; keep single ones.
  return parts.join('').replace(/\n{2,}/g, '\n').replace(/^\n+|\n+$/g, '')
}

/** Lower-case, accent-free copy of `s`, with the original index of each folded character. */
function fold(s: string): { text: string; map: number[] } {
  let text = ''
  const map: number[] = []
  let i = 0
  for (const ch of s) {
    const f = ch.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    for (let k = 0; k < f.length; k++) map.push(i)
    text += f
    i += ch.length
  }
  return { text, map }
}

interface Entry { content: string; updatedAt: number; text: string; folded: ReturnType<typeof fold> }
const cache = new Map<string, Entry>()

function bodyOf(page: Page, titleOf: TitleOf): Entry {
  // Link text follows other notes' titles, which this page's own stamp does not show: never cached.
  if (page.content.includes('"noteLink"')) {
    const text = plainText(page.content, titleOf)
    return { content: page.content, updatedAt: page.updatedAt, text, folded: fold(text) }
  }
  const hit = cache.get(page.id)
  if (hit && hit.updatedAt === page.updatedAt && hit.content === page.content) return hit
  const text = plainText(page.content)
  const entry = { content: page.content, updatedAt: page.updatedAt, text, folded: fold(text) }
  cache.set(page.id, entry)
  return entry
}

function snippetAt(body: Entry, foldedIndex: number): string {
  const { text, folded } = body
  const start = foldedIndex < folded.map.length ? folded.map[foldedIndex] : 0
  const from = Math.max(0, start - SNIPPET_SIDE)
  const to = Math.min(text.length, start + SNIPPET_SIDE)
  const piece = text.slice(from, to).replace(/\s+/g, ' ').trim()
  return `${from > 0 ? '…' : ''}${piece}${to < text.length ? '…' : ''}`
}

export const searchCacheSize = () => cache.size

export function searchPages(pages: Page[], query: string, limit = 30): SearchHit[] {
  const byId = new Map(pages.map((p) => [p.id, p]))
  const titleOf: TitleOf = (id) => {
    const p = byId.get(id)
    return p && p.deletedAt === null ? p.title || 'Untitled' : null
  }
  const live = byId
  for (const id of cache.keys()) if (!live.has(id)) cache.delete(id)
  const words = fold(query).text.split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const titleHits: Array<{ page: Page; snippet: string }> = []
  const textHits: Array<{ page: Page; snippet: string }> = []
  for (const page of pages) {
    if (page.deletedAt !== null) continue
    const title = fold(page.title).text
    const body = bodyOf(page, titleOf)
    const inTitle = words.every((w) => title.includes(w))
    const inAll = inTitle || words.every((w) => title.includes(w) || body.folded.text.includes(w))
    if (!inAll) continue
    // Snippet around the first query word that occurs in the text; a title hit with none shows the start.
    let at = -1
    for (const w of words) {
      at = body.folded.text.indexOf(w)
      if (at >= 0) break
    }
    const snippet = at >= 0 ? snippetAt(body, at) : snippetAt(body, 0)
    ;(inTitle ? titleHits : textHits).push({ page, snippet })
  }
  const recent = (a: { page: Page }, b: { page: Page }) => b.page.updatedAt - a.page.updatedAt
  titleHits.sort(recent)
  textHits.sort(recent)
  return [
    ...titleHits.map((h) => ({ id: h.page.id, title: h.page.title, snippet: h.snippet, titleMatch: true })),
    ...textHits.map((h) => ({ id: h.page.id, title: h.page.title, snippet: h.snippet, titleMatch: false })),
  ].slice(0, limit)
}

import { subtaskList, type Task } from '../tasks/taskModel'
import type { Page } from './pageModel'

export interface SearchHit { id: string; title: string; snippet: string; titleMatch: boolean }

const BLOCKS = new Set(['paragraph', 'heading', 'listItem', 'taskItem', 'blockquote', 'codeBlock', 'tableRow'])
const SNIPPET_SIDE = 40
const MISSING = 'Missing note'
/** Title of a live note by id, or null when it is trashed or gone. */
export type TitleOf = (id: string) => string | null

/** Text and note links, in order. Titles are not part of it: they change without this note changing. */
type Part = string | { link: string }

function collect(node: unknown, out: Part[]): void {
  if (!node || typeof node !== 'object') return
  const n = node as { type?: unknown; text?: unknown; content?: unknown }
  if (typeof n.text === 'string') out.push(n.text)
  if (n.type === 'hardBreak') out.push('\n')
  if (n.type === 'noteLink') {
    const id = (n as { attrs?: { pageId?: unknown } }).attrs?.pageId
    out.push(typeof id === 'string' ? { link: id } : MISSING)
  }
  if (Array.isArray(n.content)) {
    for (const child of n.content) collect(child, out)
    if (typeof n.type === 'string' && BLOCKS.has(n.type)) out.push('\n')
  }
}

function partsOf(content: string): Part[] {
  if (!content) return []
  let json: unknown
  try { json = JSON.parse(content) } catch { return [] }
  const parts: Part[] = []
  collect(json, parts)
  return parts
}

function render(parts: Part[], titleOf: TitleOf): string {
  const joined = parts.map((p) => (typeof p === 'string' ? p : (titleOf(p.link) ?? MISSING))).join('')
  // Blocks nested in blocks leave runs of breaks; keep single ones.
  return joined.replace(/\n{2,}/g, '\n').replace(/^\n+|\n+$/g, '')
}

/** TipTap JSON → text with a line break between blocks. Invalid content gives ''. */
export function plainText(content: string, titleOf: TitleOf = () => null): string {
  return render(partsOf(content), titleOf)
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

interface Entry {
  content: string
  updatedAt: number
  parts: Part[]
  /** Ids of the notes linked to, in order. Empty for most notes. */
  links: string[]
  /** The titles the text was built with, as one string; '' with no links. A different one rebuilds the text. */
  sig: string
  text: string
  folded: ReturnType<typeof fold>
}
const cache = new Map<string, Entry>()

/** Parsed once per content. Notes with links only rebuild their text when a target's title changed. */
function bodyOf(page: Page, titleOf: TitleOf): Entry {
  let entry = cache.get(page.id)
  if (!entry || entry.updatedAt !== page.updatedAt || entry.content !== page.content) {
    const parts = partsOf(page.content)
    const links = parts.filter((p): p is { link: string } => typeof p !== 'string').map((p) => p.link)
    entry = { content: page.content, updatedAt: page.updatedAt, parts, links, sig: '\u0000', text: '', folded: { text: '', map: [] } }
    cache.set(page.id, entry)
  }
  const sig = entry.links.map((id) => titleOf(id) ?? '\u0001').join('\u0000')
  if (sig !== entry.sig) {
    entry.sig = sig
    entry.text = render(entry.parts, titleOf)
    entry.folded = fold(entry.text)
  }
  return entry
}

function snippetAt(body: Pick<Entry, 'text' | 'folded'>, foldedIndex: number): string {
  const { text, folded } = body
  const start = foldedIndex < folded.map.length ? folded.map[foldedIndex] : 0
  const from = Math.max(0, start - SNIPPET_SIDE)
  const to = Math.min(text.length, start + SNIPPET_SIDE)
  const piece = text.slice(from, to).replace(/\s+/g, ' ').trim()
  return `${from > 0 ? '…' : ''}${piece}${to < text.length ? '…' : ''}`
}

export interface TaskHit { id: string; title: string; snippet: string; done: boolean }

/** Tasks with every word in the title, the subtasks or the notes: by title first, open before done. The snippet is there only when the notes matched. */
export function searchTasks(tasks: Pick<Task, 'id' | 'title' | 'notes' | 'status' | 'deletedAt' | 'subtasks'>[], query: string, limit: number): TaskHit[] {
  const words = fold(query).text.split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const ranked: Array<{ rank: number; hit: TaskHit }> = []
  for (const t of tasks) {
    if (t.deletedAt !== null) continue
    const title = fold(t.title).text
    const missing = words.filter((w) => !title.includes(w))
    let snippet = ''
    if (missing.length > 0) {
      const text = [...subtaskList(t).map((s) => s.title), t.notes].join('\n')
      const body = { text, folded: fold(text) }
      if (!missing.every((w) => body.folded.text.includes(w))) continue
      snippet = snippetAt(body, body.folded.text.indexOf(missing[0]))
    }
    const done = t.status === 'done'
    ranked.push({ rank: (snippet ? 2 : 0) + (done ? 1 : 0), hit: { id: t.id, title: t.title, snippet, done } })
  }
  return ranked.sort((a, b) => a.rank - b.rank).slice(0, limit).map((r) => r.hit)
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

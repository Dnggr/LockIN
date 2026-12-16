import { orderBetween, buildTree, type Page } from '../notes/pageModel'
import { createPage, savePage, type RepoCtx } from '../notes/pagesRepo'
import { namedRoots, noteUnder } from '../notes/rootNotes'
import { BUILTIN_NOTE_TEMPLATES, type NoteTemplate } from '../templates/noteTemplates'
import type { DateStr } from '../tasks/dates'

export const JOURNAL_ROOT_TITLE = 'Journal'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** `Journal — Wed, Dec 16, 2026` for a local date. */
export function journalTitle(d: DateStr): string {
  const [y, m, day] = d.split('-').map(Number)
  const wd = DAYS[new Date(Date.UTC(y, m - 1, day)).getUTCDay()]
  return `Journal — ${wd}, ${MONTHS[m - 1]} ${day}, ${y}`
}

/** The template content a setting value names. Blank, a deleted or unknown template all give an empty note. */
export function resolveJournalTemplate(setting: string, own: NoteTemplate[]): string {
  if (setting.startsWith('builtin:')) return BUILTIN_NOTE_TEMPLATES.find((t) => t.name === setting.slice(8))?.content ?? ''
  if (setting === 'blank') return ''
  return own.find((t) => t.id === setting && !t.deletedAt)?.content ?? ''
}
export const journalContent = resolveJournalTemplate

/** True when the setting names a template that no longer exists, so the select shows Blank. */
export const templateExists = (setting: string, own: NoteTemplate[]): boolean =>
  setting === 'blank' ||
  (setting.startsWith('builtin:') ? BUILTIN_NOTE_TEMPLATES.some((t) => t.name === setting.slice(8)) : own.some((t) => t.id === setting && !t.deletedAt))

// Writes are not awaited, and the store may not show a new page yet when the next click arrives.
// These remember what this session just created, so a second call reuses it. `seen` turns true once the
// store has shown the page: from then on a missing page means it was purged, and the entry is dropped.
interface Made { id: string; seen: boolean }
const madeNotes = new Map<string, Made>()
const madeRoots = new Map<string, Made>()
export function resetJournalGuard(): void {
  madeNotes.clear()
  madeRoots.clear()
}

/** The remembered id if it is still usable (not trashed, not purged after being seen), else null and the entry is dropped. */
function remembered(map: Map<string, Made>, key: string, pages: Page[]): string | null {
  const m = map.get(key)
  if (!m) return null
  const p = pages.find((x) => x.id === m.id)
  if (p) m.seen = true
  if (p ? p.deletedAt === null : !m.seen) return m.id
  map.delete(key)
  return null
}

/** True when the page sits under a live root `Journal` (or is that root's descendant), all of it live. */
export function isInJournal(pages: Page[], id: string | undefined): boolean {
  const byId = new Map(pages.map((p) => [p.id, p]))
  let p = id ? byId.get(id) : undefined
  for (let n = 0; p && n < 100; n++) {
    if (p.deletedAt !== null) return false
    if (p.parentId === null) return n > 0 && p.title === JOURNAL_ROOT_TITLE
    p = byId.get(p.parentId)
  }
  return false
}

/**
 * Finds today's note by exact title under any live root `Journal`, or creates it (and the root).
 * Returns its id. `content` is a raw template string; empty leaves the note blank.
 */
export function openJournal(ctx: RepoCtx, pages: Page[], date: DateStr, content: string): string {
  const title = journalTitle(date)
  const roots = buildTree(pages)
  const rootNodes = namedRoots(roots, JOURNAL_ROOT_TITLE)
  const noteKey = `${ctx.uid}/${title}`
  const rootKey = ctx.uid
  // Looked up first so a page the store now shows is marked as seen.
  const made = remembered(madeNotes, noteKey, pages)
  const madeRoot = remembered(madeRoots, rootKey, pages)
  const found = noteUnder(rootNodes, title)
  if (found) return found.id
  if (made) return made

  let rootId = rootNodes[0]?.page.id
  if (!rootId) {
    if (madeRoot) rootId = madeRoot
    else {
      rootId = createPage(ctx, { parentId: null, order: orderBetween(roots[roots.length - 1]?.page.order ?? null, null), title: JOURNAL_ROOT_TITLE })
      madeRoots.set(rootKey, { id: rootId, seen: false })
    }
  }
  const last = rootNodes[0]?.children[rootNodes[0].children.length - 1]?.page.order ?? null
  const id = createPage(ctx, { parentId: rootId, order: orderBetween(last, null), title })
  if (content) savePage(ctx, id, { content })
  madeNotes.set(noteKey, { id, seen: false })
  return id
}

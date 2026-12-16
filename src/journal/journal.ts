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
// These remember what this session just created, so a second call reuses it.
const madeNotes = new Map<string, string>()
const madeRoots = new Map<string, string>()
export function resetJournalGuard(): void {
  madeNotes.clear()
  madeRoots.clear()
}

const isTrashed = (pages: Page[], id: string) => pages.some((p) => p.id === id && p.deletedAt !== null)

/**
 * Finds today's note by exact title under any live root `Journal`, or creates it (and the root).
 * Returns its id. `content` is a raw template string; empty leaves the note blank.
 */
export function openJournal(ctx: RepoCtx, pages: Page[], date: DateStr, content: string): string {
  const title = journalTitle(date)
  const roots = buildTree(pages)
  const rootNodes = namedRoots(roots, JOURNAL_ROOT_TITLE)
  const found = noteUnder(rootNodes, title)
  if (found) return found.id

  const noteKey = `${ctx.uid}/${title}`
  const made = madeNotes.get(noteKey)
  if (made && !isTrashed(pages, made)) return made

  const rootKey = ctx.uid
  let rootId = rootNodes[0]?.page.id
  if (!rootId) {
    const madeRoot = madeRoots.get(rootKey)
    if (madeRoot && !isTrashed(pages, madeRoot)) rootId = madeRoot
    else {
      rootId = createPage(ctx, { parentId: null, order: orderBetween(roots[roots.length - 1]?.page.order ?? null, null), title: JOURNAL_ROOT_TITLE })
      madeRoots.set(rootKey, rootId)
    }
  }
  const last = rootNodes[0]?.children[rootNodes[0].children.length - 1]?.page.order ?? null
  const id = createPage(ctx, { parentId: rootId, order: orderBetween(last, null), title })
  if (content) savePage(ctx, id, { content })
  madeNotes.set(noteKey, id)
  return id
}

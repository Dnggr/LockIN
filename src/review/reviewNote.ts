import { bullets, docString, heading, paragraph, type Node } from '../notes/docBuilder'
import { buildTree, orderBetween, type Page } from '../notes/pageModel'
import { namedRoots, noteUnder } from '../notes/rootNotes'
import { createPage, savePage, type RepoCtx } from '../notes/pagesRepo'
import { MOOD_LABELS, type Mood } from '../health/healthModel'
import type { DateStr } from '../tasks/dates'
import type { WeekStats } from './reviewModel'

export const REVIEWS_ROOT_TITLE = 'Weekly reviews'
export interface ReviewAnswers { well: string; notWell: string; focus: string }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function shortDate(d: DateStr): string {
  const [, m, day] = d.split('-').map(Number)
  return `${MONTHS[m - 1]} ${day}`
}
export const rangeLabel = (start: DateStr, end: DateStr) => `${shortDate(start)}–${shortDate(end)}`
export const reviewTitle = (start: DateStr, end: DateStr) => `Weekly review — ${rangeLabel(start, end)}`

const dash = '—'
const hm = (min: number) => `${Math.floor(min / 60)} h ${min % 60} min`
const one = (n: number | null, unit = '') => (n === null ? dash : `${n.toFixed(1)}${unit}`)
export function moodText(m: number | null): string {
  return m === null ? dash : `${m.toFixed(1)} (${MOOD_LABELS[Math.min(5, Math.max(1, Math.round(m))) as Mood]})`
}

/** The stat lines shown in the view and written to the note. */
export function statLines(s: WeekStats): { tasks: string[]; health: string[]; streaks: string[] } {
  return {
    tasks: [
      `Tasks done: ${s.done}`,
      `Missed: ${s.missed}`,
      `Focus time: ${hm(s.focusMin)}`,
      `Estimate vs actual: ${s.estimateMin} min vs ${s.actualMin} min`,
    ],
    health: [
      `Average sleep: ${one(s.avgSleep, ' h')}`,
      `Water: ${one(s.avgWater)} / ${s.waterGoal} glasses a day`,
      `Average mood: ${moodText(s.avgMood)}`,
    ],
    streaks: s.streaks.map((h) => `${h.name}: ${h.days} ${h.days === 1 ? 'day' : 'days'}`),
  }
}

/** The view's lines: only what was recorded. The note keeps every line, so all weeks look alike. */
export function shownLines(s: WeekStats): { estimate: string | null; health: string[]; streaks: string[] } {
  const { health, streaks } = statLines(s)
  return {
    estimate: s.estimateMin > 0 ? `Tasks with an estimate took ${hm(s.actualMin)}; you planned ${hm(s.estimateMin)}.` : null,
    health: health.filter((_, i) => [s.avgSleep, s.avgWater, s.avgMood][i] !== null),
    streaks,
  }
}

export function reviewContent(stats: WeekStats, a: ReviewAnswers): string {
  const l = statLines(stats)
  const nodes: Node[] = [
    heading(2, 'Tasks and focus'),
    bullets(l.tasks),
    heading(2, 'Health'),
    bullets(l.health),
    heading(2, 'Streaks'),
    l.streaks.length ? bullets(l.streaks) : paragraph(dash),
    heading(2, 'What went well?'),
    paragraph(a.well),
    heading(2, "What didn't?"),
    paragraph(a.notWell),
    heading(2, 'What is the focus next week?'),
    paragraph(a.focus),
  ]
  return docString(nodes)
}

const QUESTIONS: [keyof ReviewAnswers, string][] = [['well', 'What went well?'], ['notWell', "What didn't?"], ['focus', 'What is the focus next week?']]
const isNode = (n: unknown): n is Node => typeof n === 'object' && n !== null
const kids = (n: Node): Node[] => (Array.isArray(n.content) ? n.content.filter(isNode) : [])
/** Title of a live note by id, or null when it is trashed or gone. */
type TitleOf = (id: string) => string | null
const noTitle: TitleOf = () => null
const textOf = (n: Node, titleOf: TitleOf = noTitle): string => {
  if (n.type === 'hardBreak') return '\n'
  // A link is kept as the title it shows, so the text survives a save of the answers.
  if (n.type === 'noteLink') return (typeof n.attrs?.pageId === 'string' ? titleOf(n.attrs.pageId) : null) ?? 'Missing note'
  return typeof n.text === 'string' ? n.text : kids(n).map((k) => textOf(k, titleOf)).join('')
}

/** One block as plain text lines; lists become `- ` / `1. ` lines, nested items indented two spaces. */
function blockLines(n: Node, titleOf: TitleOf, depth = 0): string[] {
  const pad = '  '.repeat(depth)
  if (n.type === 'bulletList' || n.type === 'orderedList' || n.type === 'taskList') {
    return kids(n).flatMap((item, i) => {
      const mark = n.type === 'orderedList' ? `${i + 1}. ` : n.type === 'taskList' ? (item.attrs?.checked ? '- [x] ' : '- [ ] ') : '- '
      const parts = kids(item)
      const first = parts.find((c) => !/List$/.test(c.type))
      const nested = parts.filter((c) => /List$/.test(c.type)).flatMap((c) => blockLines(c, titleOf, depth + 1))
      return [pad + mark + (first ? textOf(first, titleOf) : ''), ...nested]
    })
  }
  return [textOf(n, titleOf)]
}

/** Reads the three answers back out of a saved review note; null when it is not a review note. */
export function parseAnswers(content: string, titleOf: TitleOf = noTitle): ReviewAnswers | null {
  let doc: Node
  try { doc = JSON.parse(content) as Node } catch { return null }
  const nodes = isNode(doc) ? kids(doc) : []
  const out: ReviewAnswers = { well: '', notWell: '', focus: '' }
  let found = false
  let key: keyof ReviewAnswers | null = null
  let lines: string[] = []
  const flush = () => { if (key) out[key] = lines.join('\n').trimEnd() }
  for (const n of nodes) {
    if (n.type === 'heading') {
      flush()
      key = QUESTIONS.find(([, q]) => q === textOf(n))?.[0] ?? null
      lines = []
      if (key) found = true
    } else if (key) lines.push(...blockLines(n, titleOf))
  }
  flush()
  return found ? out : null
}

/** The week's saved note: exact title under any live root `Weekly reviews`, or null. */
export function findReviewNote(pages: Page[], stats: WeekStats): Page | null {
  return noteUnder(namedRoots(buildTree(pages), REVIEWS_ROOT_TITLE), reviewTitle(stats.start, stats.end))
}

/** R7: one note per week, found by exact title under the live root `Weekly reviews`; overwritten, else created. Returns the page id. */
export function saveReview(ctx: RepoCtx, pages: Page[], stats: WeekStats, answers: ReviewAnswers): string {
  const title = reviewTitle(stats.start, stats.end)
  const content = reviewContent(stats, answers)
  const roots = buildTree(pages)
  const reviewRootNodes = namedRoots(roots, REVIEWS_ROOT_TITLE)
  const root = reviewRootNodes[0]
  const existing = noteUnder(reviewRootNodes, title)
  if (existing) {
    savePage(ctx, existing.id, { content })
    return existing.id
  }
  const rootId = root
    ? root.page.id
    : createPage(ctx, { parentId: null, order: orderBetween(roots[roots.length - 1]?.page.order ?? null, null), title: REVIEWS_ROOT_TITLE })
  const lastChild = root?.children[root.children.length - 1]?.page.order ?? null
  const id = createPage(ctx, { parentId: rootId, order: orderBetween(lastChild, null), title })
  savePage(ctx, id, { content })
  return id
}

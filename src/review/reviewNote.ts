import { bullets, docString, heading, paragraph, type Node } from '../notes/docBuilder'
import { buildTree, orderBetween, type Page } from '../notes/pageModel'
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
const textOf = (n: Node): string => n.text ?? (n.content ?? []).map(textOf).join('')

/** Reads the three answers back out of a saved review note; null when it is not a review note. */
export function parseAnswers(content: string): ReviewAnswers | null {
  let doc: Node
  try { doc = JSON.parse(content) as Node } catch { return null }
  const nodes = Array.isArray(doc?.content) ? doc.content : []
  const out: ReviewAnswers = { well: '', notWell: '', focus: '' }
  let found = false
  let key: keyof ReviewAnswers | null = null
  let lines: string[] = []
  const flush = () => { if (key) out[key] = lines.join('\n') }
  for (const n of nodes) {
    if (n.type === 'heading') {
      flush()
      key = QUESTIONS.find(([, q]) => q === textOf(n))?.[0] ?? null
      lines = []
      if (key) found = true
    } else if (key && n.type === 'paragraph') lines.push(textOf(n))
  }
  flush()
  return found ? out : null
}

/** The week's saved note: exact title under the live root `Weekly reviews`, or null. */
export function findReviewNote(pages: Page[], stats: WeekStats): Page | null {
  const title = reviewTitle(stats.start, stats.end)
  const root = buildTree(pages).find((n) => n.page.title === REVIEWS_ROOT_TITLE)
  return root?.children.find((n) => n.page.title === title)?.page ?? null
}

/** R7: one note per week, found by exact title under the live root `Weekly reviews`; overwritten, else created. Returns the page id. */
export function saveReview(ctx: RepoCtx, pages: Page[], stats: WeekStats, answers: ReviewAnswers): string {
  const title = reviewTitle(stats.start, stats.end)
  const content = reviewContent(stats, answers)
  const roots = buildTree(pages)
  const root = roots.find((n) => n.page.title === REVIEWS_ROOT_TITLE)
  const existing = root?.children.find((n) => n.page.title === title)
  if (existing) {
    savePage(ctx, existing.page.id, { content })
    return existing.page.id
  }
  const rootId = root
    ? root.page.id
    : createPage(ctx, { parentId: null, order: orderBetween(roots[roots.length - 1]?.page.order ?? null, null), title: REVIEWS_ROOT_TITLE })
  const lastChild = root?.children[root.children.length - 1]?.page.order ?? null
  const id = createPage(ctx, { parentId: rootId, order: orderBetween(lastChild, null), title })
  savePage(ctx, id, { content })
  return id
}

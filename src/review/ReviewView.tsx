import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useFocusStore } from '../focus/focusStore'
import { useHealthStore } from '../health/healthStore'
import { useMotivationStore } from '../motivation/motivationStore'
import { usePagesStore } from '../notes/pagesStore'
import { usePrefsStore } from '../settings/prefsStore'
import { addDays } from '../tasks/dates'
import { useTasksStore } from '../tasks/tasksStore'
import { useToday } from '../tasks/useToday'
import { clearDraft, loadDraft, saveDraft } from './reviewDraft'
import { weekStats, type WeekStats } from './reviewModel'
import type { DateStr } from '../tasks/dates'
import { findReviewNote, parseAnswers, rangeLabel, reviewTitle, saveReview, statLines, type ReviewAnswers } from './reviewNote'

const btn = 'rounded border border-neutral-300 px-3 py-1 text-sm hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800'
const area = 'mt-1 block min-h-20 w-full rounded border border-neutral-300 bg-transparent px-2 py-1 dark:border-neutral-700'

function List({ title, items }: { title: string; items: string[] }) {
  return (
    <section aria-label={title} className="space-y-1">
      <h2 className="font-semibold">{title}</h2>
      {items.length === 0 ? <p className="text-sm">—</p> : <ul className="list-disc pl-5 text-sm">{items.map((i) => <li key={i}>{i}</li>)}</ul>}
    </section>
  )
}

const validDate = (d: string | undefined): d is string => {
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false
  const [y, m, day] = d.split('-').map(Number)
  const t = new Date(y, m - 1, day)
  return t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === day
}

/** Keyed on the week start, so the answers, the saved link and the confirm reset when the week changes. */
export function ReviewView() {
  const { date } = useParams()
  const today = useToday()
  const prefs = usePrefsStore((s) => s.prefs)
  const tasks = useTasksStore((s) => s.tasks)
  const sessions = useFocusStore((s) => s.sessions)
  const health = useHealthStore((s) => s.days)
  const habits = useMotivationStore((s) => s.habits)
  const stats = weekStats({ date: validDate(date) ? date : today, today, weekStart: prefs.weekStart, waterGoal: prefs.waterGoal, tasks, sessions, health, habits })
  return <ReviewBody key={stats.start} stats={stats} today={today} />
}

function ReviewBody({ stats, today }: { stats: WeekStats; today: DateStr }) {
  const navigate = useNavigate()
  const pagesLoaded = usePagesStore((s) => s.loaded)
  const pages = usePagesStore((s) => s.pages)
  const note = findReviewNote(pages, stats)
  const titleOf = (id: string) => {
    const p = pages.find((x) => x.id === id)
    return p && p.deletedAt === null ? p.title || 'Untitled' : null
  }
  // Until the user types, the answers follow the saved note (it may arrive after mount); typing takes over.
  // A draft not yet saved as a note comes back from this device's storage (per account and week).
  const uid = usePagesStore((s) => s.uid)
  const [typed, setTyped] = useState<ReviewAnswers | null>(() => loadDraft(uid, stats.start))
  const noteAnswers = note ? parseAnswers(note.content, titleOf) : null
  const answers: ReviewAnswers = typed ?? noteAnswers ?? { well: '', notWell: '', focus: '' }
  // A-1: a draft that differs from the saved review is shown instead of it, so say so and let the user drop it.
  const draftShadowsNote =
    typed !== null && noteAnswers !== null &&
    (typed.well !== noteAnswers.well || typed.notWell !== noteAnswers.notWell || typed.focus !== noteAnswers.focus)
  const [saved, setSaved] = useState<{ id: string; title: string } | null>(null)
  const [confirming, setConfirming] = useState(false)

  const lines = statLines(stats)
  const go = (d: string) => navigate(`/review/${d}`)
  const set = (k: keyof ReviewAnswers) => (e: { target: { value: string } }) => {
    const next = { ...answers, [k]: e.target.value }
    setSaved(null)
    setTyped(next)
    saveDraft(uid, stats.start, next)
  }

  const write = () => {
    setConfirming(false)
    clearDraft(uid, stats.start)
    const { pages, ctx } = usePagesStore.getState()
    setSaved({ id: saveReview(ctx(), pages, stats, answers), title: reviewTitle(stats.start, stats.end) })
  }
  const save = () => {
    if (findReviewNote(usePagesStore.getState().pages, stats)) setConfirming(true)
    else write()
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5 px-6 py-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">Weekly review</h1>
        <span className="text-neutral-500">{rangeLabel(stats.start, stats.end)}</span>
        <button type="button" className={btn} onClick={() => go(addDays(stats.start, -7))}>Previous week</button>
        <button type="button" className={btn} disabled={stats.end >= today} onClick={() => go(addDays(stats.start, 7))}>Next week</button>
      </div>
      {note && (
        <p className="text-sm text-neutral-500">
          <span>Saved review for this week</span> · <Link className="underline" to={`/page/${note.id}`}>Open note</Link>
        </p>
      )}
      {draftShadowsNote && (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          <span>Showing your unsaved draft, not the saved review.</span>{' '}
          <button type="button" className="underline" onClick={() => { clearDraft(uid, stats.start); setTyped(null) }}>Discard draft</button>
        </p>
      )}
      <List title="Tasks and focus" items={lines.tasks} />
      <List title="Health" items={lines.health} />
      <List title="Streaks" items={lines.streaks} />
      <label className="block text-sm">What went well?<textarea className={area} value={answers.well} onChange={set('well')} /></label>
      <label className="block text-sm">What didn&apos;t?<textarea className={area} value={answers.notWell} onChange={set('notWell')} /></label>
      <label className="block text-sm">What is the focus next week?<textarea className={area} value={answers.focus} onChange={set('focus')} /></label>
      <div className="flex items-center gap-3">
        {confirming ? (
          <span className="flex items-center gap-2 text-sm">
            <span>Replace the saved review for this week?</span>
            <button type="button" className={`${btn} text-red-600`} onClick={write}>Replace</button>
            <button type="button" className={btn} onClick={() => setConfirming(false)}>Cancel</button>
          </span>
        ) : (
          <button type="button" className={btn} disabled={!pagesLoaded} onClick={save}>Save as note</button>
        )}
        {saved && (
          <p aria-live="polite" className="fx-toast text-sm">
            <span>Saved to Weekly reviews</span>: <Link className="underline" to={`/page/${saved.id}`}>{saved.title}</Link>
          </p>
        )}
      </div>
    </div>
  )
}

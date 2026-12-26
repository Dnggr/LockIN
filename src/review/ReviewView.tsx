import { useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useFocusStore } from '../focus/focusStore'
import { useHealthStore } from '../health/healthStore'
import { useMotivationStore } from '../motivation/motivationStore'
import { usePagesStore } from '../notes/pagesStore'
import { fmtMinutes } from '../stats/charts/chartKit'
import { usePrefsStore } from '../settings/prefsStore'
import { settled } from '../sync/settled'
import { addDays } from '../tasks/dates'
import { useTasksStore } from '../tasks/tasksStore'
import { useToday } from '../tasks/useToday'
import { clearDraft, loadDraft, saveDraft } from './reviewDraft'
import { weekStats, type WeekStats } from './reviewModel'
import type { DateStr } from '../tasks/dates'
import { findReviewNote, parseAnswers, rangeLabel, reviewTitle, saveReview, shownLines, type ReviewAnswers } from './reviewNote'

const btn = 'rounded border border-neutral-300 px-3 py-1 text-sm hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800'
const area = 'mt-1 block min-h-20 w-full rounded border border-neutral-300 bg-transparent px-2 py-1 dark:border-neutral-700'

const SHOWN = 5

function Tile({ label, value, sub }: { label: string; value: ReactNode; sub?: string }) {
  return (
    <div className="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
      <div className="text-xs text-neutral-500 dark:text-neutral-400">{label}</div>
      <div className="mt-1 text-xl font-semibold">{value}</div>
      {sub && <div className="text-xs text-neutral-500 dark:text-neutral-400">{sub}</div>}
    </div>
  )
}

/** The week's tasks by name: what a review is about. Long lists open on demand. */
function TaskNames({ title, tasks }: { title: string; tasks: WeekStats['doneTasks'] }) {
  const [all, setAll] = useState(false)
  if (tasks.length === 0) return null
  return (
    <section aria-label={title}>
      <h2 className="font-semibold">{title}</h2>
      <ul className="mt-1 text-sm">
        {(all ? tasks : tasks.slice(0, SHOWN)).map((t) => (
          <li key={t.id}><Link to={`/tasks/${t.id}`} className="block break-words py-1 hover:underline">{t.title}</Link></li>
        ))}
      </ul>
      {tasks.length > SHOWN && (
        <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} className="py-1 text-sm text-blue-600 hover:underline dark:text-blue-400">
          {all ? 'Show fewer' : `Show all ${tasks.length}`}
        </button>
      )}
    </section>
  )
}

/** What was recorded, or what to do about it. Until the server has answered, neither. */
function Section({ title, items, ready, empty, to, action }: { title: string; items: string[]; ready: boolean; empty: string; to: string; action: string }) {
  return (
    <section aria-label={title} className="space-y-1">
      <h2 className="font-semibold">{title}</h2>
      {items.length > 0
        ? <ul className="list-disc pl-5 text-sm">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
        : ready && <p className="text-sm text-neutral-500">{empty} <Link to={to} className="text-blue-600 hover:underline dark:text-blue-400">{action}</Link></p>}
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
  const day = validDate(date) ? date : today
  const of = (date: DateStr) => weekStats({ date, today, weekStart: prefs.weekStart, waterGoal: prefs.waterGoal, tasks, sessions, health, habits })
  const stats = of(day)
  return <ReviewBody key={stats.start} stats={stats} before={of(addDays(stats.start, -7))} today={today} />
}

function ReviewBody({ stats, before, today }: { stats: WeekStats; before: WeekStats; today: DateStr }) {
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

  const tasksReady = useTasksStore(settled)
  const focusReady = useFocusStore(settled)
  const healthReady = useHealthStore(settled)
  const habitsReady = useMotivationStore(settled)
  const lines = shownLines(stats)
  const last = stats.end >= today ? 'Last week' : 'Week before'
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
      <section aria-label="Tasks and focus" className="space-y-2">
        <div className="grid grid-cols-3 gap-2 md:gap-3">
          <Tile label="Tasks done" value={tasksReady || stats.done > 0 ? stats.done : '–'} sub={before.done > 0 ? `${last}: ${before.done}` : undefined} />
          <Tile label="Missed" value={tasksReady || stats.missed > 0 ? stats.missed : '–'} />
          <Tile label="Focus time" value={focusReady || stats.focusMin > 0 ? fmtMinutes(stats.focusMin) : '–'} sub={before.focusMin > 0 ? `${last}: ${fmtMinutes(before.focusMin)}` : undefined} />
        </div>
        {lines.estimate && <p className="text-sm text-neutral-600 dark:text-neutral-400">{lines.estimate}</p>}
      </section>
      <TaskNames title="Done" tasks={stats.doneTasks} />
      <TaskNames title="Not done on its day" tasks={stats.missedTasks} />
      <Section title="Health" items={lines.health} ready={healthReady} empty="Nothing logged." to="/health" action="Log sleep, water or mood" />
      <Section title="Streaks" items={lines.streaks} ready={habitsReady} empty="No habits yet." to="/motivation" action="Add one" />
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
          <button type="button" className="rounded bg-blue-600 px-4 py-1.5 text-sm text-white hover:bg-blue-500 disabled:opacity-50" disabled={!pagesLoaded} onClick={save}>Save as note</button>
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

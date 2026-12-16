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
import { weekStats } from './reviewModel'
import { rangeLabel, reviewTitle, saveReview, statLines, type ReviewAnswers } from './reviewNote'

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

export function ReviewView() {
  const { date } = useParams()
  const navigate = useNavigate()
  const today = useToday()
  const prefs = usePrefsStore((s) => s.prefs)
  const tasks = useTasksStore((s) => s.tasks)
  const sessions = useFocusStore((s) => s.sessions)
  const health = useHealthStore((s) => s.days)
  const habits = useMotivationStore((s) => s.habits)
  const [answers, setAnswers] = useState<ReviewAnswers>({ well: '', notWell: '', focus: '' })
  const [saved, setSaved] = useState<{ id: string; title: string } | null>(null)

  const stats = weekStats({ date: date ?? today, today, weekStart: prefs.weekStart, waterGoal: prefs.waterGoal, tasks, sessions, health, habits })
  const lines = statLines(stats)
  const go = (d: string) => { setSaved(null); navigate(`/review/${d}`) }
  const set = (k: keyof ReviewAnswers) => (e: { target: { value: string } }) => { setSaved(null); setAnswers({ ...answers, [k]: e.target.value }) }

  const save = () => {
    const { pages, ctx } = usePagesStore.getState()
    setSaved({ id: saveReview(ctx(), pages, stats, answers), title: reviewTitle(stats.start, stats.end) })
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5 px-6 py-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">Weekly review</h1>
        <span className="text-neutral-500">{rangeLabel(stats.start, stats.end)}</span>
        <button type="button" className={btn} onClick={() => go(addDays(stats.start, -7))}>Previous week</button>
        <button type="button" className={btn} disabled={stats.end >= today} onClick={() => go(addDays(stats.start, 7))}>Next week</button>
      </div>
      <List title="Tasks and focus" items={lines.tasks} />
      <List title="Health" items={lines.health} />
      <List title="Streaks" items={lines.streaks} />
      <label className="block text-sm">What went well?<textarea className={area} value={answers.well} onChange={set('well')} /></label>
      <label className="block text-sm">What didn&apos;t?<textarea className={area} value={answers.notWell} onChange={set('notWell')} /></label>
      <label className="block text-sm">What is the focus next week?<textarea className={area} value={answers.focus} onChange={set('focus')} /></label>
      <div className="flex items-center gap-3">
        <button type="button" className={btn} onClick={save}>Save as note</button>
        {saved && (
          <p aria-live="polite" className="text-sm">
            <span>Saved to Weekly reviews</span>: <Link className="underline" to={`/page/${saved.id}`}>{saved.title}</Link>
          </p>
        )}
      </div>
    </div>
  )
}

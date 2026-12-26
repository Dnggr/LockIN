import { useMemo, useState } from 'react'
import { useToday } from '../tasks/useToday'
import { ConfirmDelete } from './ConfirmDelete'
import { DayToggles } from './DayToggles'
import { createGoal } from './goalsRepo'
import { GoalList } from './GoalList'
import { createHabit } from './habitsRepo'
import { HabitList } from './HabitList'
import { useMotivationStore } from './motivationStore'
import { QuoteCard } from './QuoteCard'
import { createQuote, QUOTE_AUTHOR_MAX, QUOTE_TEXT_MAX, trashQuote } from './quotesRepo'

const input = 'rounded border border-neutral-300 bg-transparent px-2 py-1 dark:border-neutral-700'
const section = 'space-y-3 border-t border-neutral-200 pt-4 dark:border-neutral-800'
const primary = 'rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-500 disabled:opacity-50 disabled:hover:bg-blue-600'
const ctx = () => useMotivationStore.getState().ctx()

function AddQuote() {
  const [text, setText] = useState('')
  const [author, setAuthor] = useState('')
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
      e.preventDefault()
      if (text.trim() === '') return
      createQuote(ctx(), { text: text.trim(), author: author.trim() })
      setText(''); setAuthor('')
    }}>
      <label className="text-sm">Quote text
        <input value={text} maxLength={QUOTE_TEXT_MAX} onChange={(e) => setText(e.target.value)} className={`${input} mt-1 block w-64`} />
      </label>
      <label className="text-sm">Author
        <input value={author} maxLength={QUOTE_AUTHOR_MAX} onChange={(e) => setAuthor(e.target.value)} className={`${input} mt-1 block w-40`} />
      </label>
      <button type="submit" disabled={text.trim() === ''} className={primary}>Add quote</button>
    </form>
  )
}

function AddGoal() {
  const [name, setName] = useState('')
  const [target, setTarget] = useState('')
  const [unit, setUnit] = useState('')
  const n = Number(target)
  const valid = name.trim() !== '' && target.trim() !== '' && Number.isFinite(n) && n > 0
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
      e.preventDefault()
      if (!valid) return
      createGoal(ctx(), { name: name.trim(), target: n, unit: unit.trim() })
      setName(''); setTarget(''); setUnit('')
    }}>
      <label className="text-sm">Goal name
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Read books" className={`${input} mt-1 block w-48`} />
      </label>
      <label className="text-sm">Target
        <input type="number" min="0" step="any" placeholder="12" value={target} onChange={(e) => setTarget(e.target.value)} className={`${input} mt-1 block w-24`} />
      </label>
      <label className="text-sm">Unit
        <input placeholder="books" value={unit} onChange={(e) => setUnit(e.target.value)} className={`${input} mt-1 block w-24`} />
      </label>
      <button type="submit" disabled={!valid} className={primary}>Add goal</button>
    </form>
  )
}

function AddHabit() {
  const [name, setName] = useState('')
  const [days, setDays] = useState([0, 1, 2, 3, 4, 5, 6])
  const valid = name.trim() !== '' && days.length > 0
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
      e.preventDefault()
      if (!valid) return
      createHabit(ctx(), { name: name.trim(), days })
      setName(''); setDays([0, 1, 2, 3, 4, 5, 6])
    }}>
      <label className="text-sm">Habit name
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Stretch" className={`${input} mt-1 block w-48`} />
      </label>
      <DayToggles days={days} onChange={setDays} />
      <button type="submit" disabled={!valid} className={primary}>Add habit</button>
    </form>
  )
}

function OwnQuotes() {
  const all = useMotivationStore((s) => s.quotes)
  const quotes = useMemo(() => all.filter((q) => q.deletedAt == null).sort((a, b) => a.createdAt - b.createdAt), [all])
  return (
    <>
      {quotes.length > 0 && (
        <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
          {quotes.map((q) => (
            <li key={q.id} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="italic">“{q.text}”</span>
                {q.author && <span className="ml-2 text-sm text-neutral-500">{q.author}</span>}
              </span>
              <ConfirmDelete label={`Delete quote ${q.text}`} onConfirm={() => trashQuote(ctx(), q.id!)} />
            </li>
          ))}
        </ul>
      )}
      <AddQuote />
    </>
  )
}

export function MotivationView() {
  const today = useToday()
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-6 py-8">
      <h1 className="text-2xl font-bold">Motivation</h1>
      <section aria-label="Quote of the day" className="space-y-2">
        <h2 className="font-semibold">Quote of the day</h2>
        <QuoteCard date={today} />
      </section>
      <section aria-label="Habits" className={section}>
        <h2 className="font-semibold">Habits</h2>
        <HabitList date={today} />
        <AddHabit />
      </section>
      <section aria-label="Goals" className={section}>
        <h2 className="font-semibold">Goals</h2>
        <GoalList />
        <AddGoal />
      </section>
      <section aria-label="Your quotes" className={section}>
        <h2 className="font-semibold">Your quotes</h2>
        <OwnQuotes />
      </section>
    </div>
  )
}

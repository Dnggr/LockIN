import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { addToGoal, trashGoal, updateGoal } from './goalsRepo'
import { goalProgress, type Goal } from './motivationModel'
import { useMotivationReady, useMotivationStore } from './motivationStore'
import { celebrate } from '../ui/celebrate'
import { useGlide } from '../ui/useGlide'
import { ConfirmDelete } from './ConfirmDelete'

const input = 'rounded border border-neutral-300 bg-transparent px-2 py-1 dark:border-neutral-700'
const small = 'rounded border border-neutral-300 px-2 py-0.5 text-sm hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'
const ctx = () => useMotivationStore.getState().ctx()

export function ProgressBar({ name, pct }: { name: string; pct: number }) {
  return (
    <div role="progressbar" aria-label={`${name} progress`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}
      className="h-2 w-full overflow-hidden rounded bg-neutral-200 dark:bg-neutral-800">
      <div className="fx-bar h-full bg-blue-600" style={{ width: `${pct}%` }} />
    </div>
  )
}

/** Confetti as the goal is reached, not each time it is passed further. */
const reached = (goal: Goal, current: number) => { if (goal.current < goal.target && current >= goal.target) celebrate('big') }

function Current({ goal }: { goal: Goal }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const finish = (save: boolean) => {
    setEditing(false)
    const n = Number(text)
    if (save && text.trim() !== '' && Number.isFinite(n) && n !== goal.current) {
      reached(goal, n)
      updateGoal(ctx(), goal.id, { current: n })
    }
  }
  if (editing) {
    return (
      <input autoFocus aria-label="Progress" type="number" value={text} className={`${input} w-24`}
        onChange={(e) => setText(e.target.value)} onBlur={() => finish(true)}
        onKeyDown={(e) => { if (e.key === 'Enter') finish(true); else if (e.key === 'Escape') finish(false) }} />
    )
  }
  return (
    <span className="tabular-nums">
      <button type="button" aria-label="Edit progress" onClick={() => { setText(String(goal.current)); setEditing(true) }} className="underline decoration-dotted">
        {goal.current}
      </button>
      {` / ${goal.target}${goal.unit ? ` ${goal.unit}` : ''}`}
    </span>
  )
}

function GoalRow({ goal, compact }: { goal: Goal; compact: boolean }) {
  const [amount, setAmount] = useState('')
  const n = Number(amount)
  const add = (by: number) => { reached(goal, goal.current + by); addToGoal(ctx(), goal.id, by) }
  const valid = amount.trim() !== '' && Number.isFinite(n) && n !== 0
  return (
    <li data-goal={goal.id} className="space-y-1 py-2">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 truncate font-medium">{goal.name}</span>
        {compact ? (
          <span className="shrink-0 whitespace-nowrap tabular-nums text-sm">{`${goal.current} / ${goal.target}${goal.unit ? ` ${goal.unit}` : ''}`}</span>
        ) : (
          <ConfirmDelete label={`Delete goal ${goal.name}`} onConfirm={() => trashGoal(ctx(), goal.id)} />
        )}
      </div>
      <ProgressBar name={goal.name} pct={Math.round(goalProgress(goal) * 100)} />
      {!compact && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Current goal={goal} />
          <button type="button" className={small} onClick={() => add(-1)}>−1</button>
          <button type="button" className={small} onClick={() => add(1)}>+1</button>
          <input type="number" aria-label="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${input} w-20`} />
          <button type="button" className={small} disabled={!valid}
            onClick={() => { if (valid) { add(n); setAmount('') } }}>Add</button>
        </div>
      )}
    </li>
  )
}

/** compact: names, bars and `current / target unit` only (Today page). */
export function GoalList({ compact = false, hideEmpty = false }: { compact?: boolean; hideEmpty?: boolean }) {
  const all = useMotivationStore((s) => s.goals)
  const goals = useMemo(() => all.filter((g) => g.deletedAt === null).sort((a, b) => a.createdAt - b.createdAt), [all])
  const ready = useMotivationReady()
  const box = useRef<HTMLUListElement>(null)
  useGlide(box, 'data-goal')
  if (goals.length === 0) {
    if (!ready || hideEmpty) return null
    return (
      <p className="text-sm text-neutral-500">
        No goals yet.{compact && <> <Link to="/motivation" className="underline">Add one</Link></>}
      </p>
    )
  }
  return (
    <ul ref={box} className="divide-y divide-neutral-200 dark:divide-neutral-800">
      {goals.map((g) => <GoalRow key={g.id} goal={g} compact={compact} />)}
    </ul>
  )
}

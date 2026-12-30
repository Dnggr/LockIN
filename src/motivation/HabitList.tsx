import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import type { DateStr } from '../tasks/dates'
import { setCheckin, trashHabit, updateHabit } from './habitsRepo'
import { isScheduled, streak, type Habit } from './motivationModel'
import { useMotivationReady, useMotivationStore } from './motivationStore'
import { celebrate } from '../ui/celebrate'
import { useGlide } from '../ui/useGlide'
import { ConfirmDelete } from './ConfirmDelete'
import { DayToggles } from './DayToggles'

const input = 'rounded border border-neutral-300 bg-transparent px-2 py-1 dark:border-neutral-700'
const small = 'rounded border border-neutral-300 px-2 py-0.5 text-sm hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'
const ctx = () => useMotivationStore.getState().ctx()

function Edit({ habit, onDone }: { habit: Habit; onDone: () => void }) {
  const [name, setName] = useState(habit.name)
  const [days, setDays] = useState(habit.days)
  const ok = name.trim() !== '' && days.length > 0
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input aria-label="Edit habit name" value={name} onChange={(e) => setName(e.target.value)} className={input} />
      <DayToggles days={days} onChange={setDays} />
      <button type="button" className={small} disabled={!ok}
        onClick={() => { updateHabit(ctx(), habit.id, { name: name.trim(), days }); onDone() }}>Save</button>
      <button type="button" className={small} onClick={onDone}>Cancel edit</button>
    </div>
  )
}

/** Days in a row that earn a flame, and a bigger one. */
const FLAMES: [number, string][] = [[100, 'text-2xl'], [30, 'text-lg'], [7, 'text-sm']]

/** The streak, and its flame from 7 days on. A new number rolls up; the first one is just there. */
function Streak({ days }: { days: number }) {
  const first = useRef(days)
  const roll = days !== first.current
  if (roll) first.current = -1
  const flame = FLAMES.find(([n]) => days >= n)
  return (
    <span className="flex h-6 shrink-0 items-center gap-1 text-sm text-neutral-500">
      {flame && <span key={flame[0]} aria-hidden="true" data-flame={flame[0]} className={`${flame[1]} leading-none ${roll ? 'fx-bump' : ''}`}>🔥</span>}
      <span key={days} className={roll ? 'fx-roll' : ''}>{days} day streak</span>
    </span>
  )
}

function HabitRow({ habit, date, manage }: { habit: Habit; date: DateStr; manage: boolean }) {
  const [editing, setEditing] = useState(false)
  const scheduled = isScheduled(habit, date)
  const checked = habit.checkins[date] === true
  const n = streak(habit, date)
  const check = (at: HTMLInputElement) => {
    setCheckin(ctx(), habit.id, date, at.checked)
    if (!at.checked) return
    const days = streak({ ...habit, checkins: { ...habit.checkins, [date]: true } }, date)
    celebrate(FLAMES.some(([f]) => f === days) ? 'big' : 'small', at)
  }
  return (
    <li data-habit={habit.id} className="space-y-1 py-2">
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-3">
          {scheduled ? (
            <input type="checkbox" aria-label={`${habit.name} today`} checked={checked}
              onChange={(e) => check(e.target)} className="size-5" />
          ) : (
            <span className="text-sm text-neutral-500">Not today</span>
          )}
          <span className="truncate">{habit.name}</span>
          <Streak days={n} />
        </span>
        {manage && (
          <span className="flex shrink-0 items-center gap-3">
            <button type="button" aria-label={`Edit habit ${habit.name}`} onClick={() => setEditing(true)} className="text-sm text-neutral-500 hover:underline">Edit</button>
            <ConfirmDelete label={`Delete habit ${habit.name}`} onConfirm={() => trashHabit(ctx(), habit.id)} />
          </span>
        )}
      </div>
      {manage && editing && <Edit habit={habit} onDone={() => setEditing(false)} />}
    </li>
  )
}

/** onlyScheduled: hide habits not scheduled on `date` (Today page). Editing and delete show only on the full list. */
export function HabitList({ date, onlyScheduled = false }: { date: DateStr; onlyScheduled?: boolean }) {
  const all = useMotivationStore((s) => s.habits)
  const habits = useMemo(
    () => all.filter((h) => h.deletedAt === null && (!onlyScheduled || isScheduled(h, date))).sort((a, b) => a.createdAt - b.createdAt),
    [all, onlyScheduled, date],
  )
  const ready = useMotivationReady()
  const box = useRef<HTMLUListElement>(null)
  useGlide(box, 'data-habit')
  if (habits.length === 0) {
    if (!ready) return null
    return onlyScheduled ? (
      <p className="text-sm text-neutral-500">
        No habits today.
        {all.every((h) => h.deletedAt !== null) && <> <Link to="/motivation" className="underline">Add one</Link></>}
      </p>
    ) : (
      <p className="text-sm text-neutral-500">No habits yet.</p>
    )
  }
  return (
    <ul ref={box} className="divide-y divide-neutral-200 dark:divide-neutral-800">
      {habits.map((h) => <HabitRow key={h.id} habit={h} date={date} manage={!onlyScheduled} />)}
    </ul>
  )
}

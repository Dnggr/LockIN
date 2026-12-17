import { useEffect, useState } from 'react'
import { usePrefsStore } from '../settings/prefsStore'
import { addDays, type DateStr } from '../tasks/dates'
import { useToday } from '../tasks/useToday'
import { HealthCharts } from './HealthCharts'
import { sleepHours } from './healthModel'
import { addExercise, removeExercise, setSleep } from './healthRepo'
import { useHealthStore } from './healthStore'
import { MoodPicker } from './MoodPicker'
import { WaterControl } from './WaterControl'

const TYPES = ['Walk', 'Run', 'Gym', 'Bike', 'Sport', 'Other']
const input = 'rounded border border-neutral-300 bg-transparent px-2 py-1 dark:border-neutral-700'
const section = 'space-y-2 border-t border-neutral-200 pt-4 dark:border-neutral-800'
const ctx = () => useHealthStore.getState().ctx()

function Sleep({ date }: { date: DateStr }) {
  const day = useHealthStore((s) => s.byDate[date])
  const [start, setStart] = useState(day?.sleepStart ?? '')
  const [end, setEnd] = useState(day?.sleepEnd ?? '')
  const storedStart = day?.sleepStart ?? ''
  const storedEnd = day?.sleepEnd ?? ''
  useEffect(() => { setStart(storedStart); setEnd(storedEnd) }, [date, storedStart, storedEnd])
  const save = (s: string, e: string) => setSleep(ctx(), date, s || null, e || null)
  const hours = sleepHours(start || null, end || null)
  return (
    <div className="flex flex-wrap items-end gap-4">
      <label className="text-sm">
        Bedtime
        <input type="time" value={start} className={`${input} mt-1 block`}
          onChange={(e) => { setStart(e.target.value); save(e.target.value, end) }} />
      </label>
      <label className="text-sm">
        Wake time
        <input type="time" value={end} className={`${input} mt-1 block`}
          onChange={(e) => { setEnd(e.target.value); save(start, e.target.value) }} />
      </label>
      {hours !== null && <span className="pb-1 text-lg tabular-nums">{hours.toFixed(1)} h</span>}
    </div>
  )
}

function Exercise({ date }: { date: DateStr }) {
  const entries = useHealthStore((s) => s.byDate[date]?.exercise)
  const [type, setType] = useState('')
  const [minutes, setMinutes] = useState('')
  const n = Number(minutes)
  const minutesOk = Number.isInteger(n) && n >= 1 && n <= 600
  const valid = type.trim() !== '' && minutesOk
  const badMinutes = minutes.trim() !== '' && !minutesOk
  return (
    <div className="space-y-2">
      <ul className="space-y-1">
        {(entries ?? []).map((e) => (
          <li key={e.id} className="flex items-center gap-3 text-sm">
            <span>{e.type}, {e.minutes} min</span>
            <button type="button" aria-label={`Remove ${e.type}`}
              onClick={() => removeExercise(ctx(), date, e.id)}
              className="text-neutral-500 hover:text-red-600">×</button>
          </li>
        ))}
      </ul>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(ev) => {
          ev.preventDefault()
          if (!valid) return
          addExercise(ctx(), date, type.trim(), n)
          setType('')
          setMinutes('')
        }}
      >
        <label className="text-sm">
          Type
          <input list="exercise-types" maxLength={50} value={type} onChange={(e) => setType(e.target.value)}
            className={`${input} mt-1 block w-32`} />
        </label>
        <datalist id="exercise-types">{TYPES.map((t) => <option key={t} value={t} />)}</datalist>
        <label className="text-sm">
          Minutes
          <input type="number" min={1} max={600} value={minutes} onChange={(e) => setMinutes(e.target.value)}
            aria-invalid={badMinutes} className={`${input} mt-1 block w-24`} />
        </label>
        <button type="submit" disabled={!valid} className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-500 disabled:opacity-50">
          Add exercise
        </button>
        {badMinutes && <p role="alert" className="w-full text-xs text-red-600 dark:text-red-400">Enter whole minutes, 1 to 600.</p>}
      </form>
    </div>
  )
}

/** Keeps a draft string so backspacing to empty does not snap back; commits integers 1–30 on blur or Enter. */
function WaterGoal() {
  const goal = usePrefsStore((s) => s.prefs.waterGoal)
  const setPrefs = usePrefsStore((s) => s.setPrefs)
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft === null) return
    const n = Number(draft)
    if (draft.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= 30 && n !== goal) setPrefs({ waterGoal: n })
    setDraft(null)
  }
  return (
    <label className="block text-sm">
      Goal
      <input type="number" min={1} max={30} value={draft ?? String(goal)} className={`${input} ml-2 w-20`}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') commit() }} />
    </label>
  )
}

export function HealthView() {
  const today = useToday()
  const [picked, setPicked] = useState<DateStr | null>(null)
  // null follows today, so the page rolls over at midnight.
  const date = picked ?? today

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-6 py-8">
      <div>
        <h1 className="text-2xl font-bold">Health</h1>
        <p className="mt-1 text-sm text-neutral-500">LockIN only records what you enter. It does not give medical advice.</p>
      </div>
      <label className="block text-sm">
        Date
        <input type="date" value={date} min={addDays(today, -30)} max={today}
          onChange={(e) => {
            const v = e.target.value
            if (v >= addDays(today, -30) && v <= today) setPicked(v === today ? null : v)
          }}
          className={`${input} mt-1 block`} />
      </label>

      <section aria-label="Water" className={section}>
        <h2 className="font-semibold">Water</h2>
        <WaterControl date={date} />
        <WaterGoal />
      </section>
      <section aria-label="Sleep" className={section}>
        <h2 className="font-semibold">Sleep</h2>
        <Sleep date={date} />
      </section>
      <section aria-label="Exercise" className={section}>
        <h2 className="font-semibold">Exercise</h2>
        <Exercise date={date} />
      </section>
      <section aria-label="Mood" className={section}>
        <h2 className="font-semibold">Mood</h2>
        <MoodPicker date={date} withNote />
      </section>
      <HealthCharts endDate={today} />
    </div>
  )
}

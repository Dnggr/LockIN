import { useEffect, useRef } from 'react'
import { usePrefsStore } from '../settings/prefsStore'
import type { DateStr } from '../tasks/dates'
import { addWater } from './healthRepo'
import { useHealthStore } from './healthStore'

const btn =
  'h-9 w-9 rounded border border-neutral-300 text-lg leading-none hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'

/** Water count for one day: "3 / 8", plus and minus (always there, disabled at zero so the row never shifts). Writes are increments, never awaited. */
export function WaterControl({ date }: { date: DateStr }) {
  const water = useHealthStore((s) => Math.max(0, s.byDate[date]?.water ?? 0))
  const goal = usePrefsStore((s) => s.prefs.waterGoal)
  const prev = useRef(water)
  const bump = prev.current !== water
  useEffect(() => { prev.current = water }, [water])
  const change = (delta: 1 | -1) => addWater(useHealthStore.getState().ctx(), date, delta)
  return (
    <div className="flex items-center gap-3">
      <button type="button" className={`${btn} disabled:opacity-40 disabled:hover:bg-transparent`} aria-label="Remove a glass" disabled={water === 0} onClick={() => change(-1)}>−</button>
      <span key={water} className={`min-w-12 text-center text-lg tabular-nums ${bump ? 'fx-bump' : ''}`}>{water} / {goal}</span>
      <button type="button" className={btn} aria-label="Add a glass" onClick={() => change(1)}>+</button>
    </div>
  )
}

import { useEffect, useState } from 'react'
import type { DateStr } from '../tasks/dates'
import { MOOD_LABELS, type Mood } from './healthModel'
import { MOOD_NOTE_MAX, setMood } from './healthRepo'
import { useHealthStore } from './healthStore'

const LEVELS: Mood[] = [1, 2, 3, 4, 5]

/** Five mood buttons; pressing the selected one clears it. Optional note, saved on blur. */
export function MoodPicker({ date, withNote = false }: { date: DateStr; withNote?: boolean }) {
  const mood = useHealthStore((s) => s.byDate[date]?.mood ?? null)
  const stored = useHealthStore((s) => s.byDate[date]?.moodNote ?? '')
  const [note, setNote] = useState(stored)
  useEffect(() => setNote(stored), [stored, date])
  const ctx = () => useHealthStore.getState().ctx()

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5 sm:gap-2">
        {LEVELS.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mood === m}
            onClick={() => setMood(ctx(), date, mood === m ? null : m)}
            className={`rounded border px-2 sm:px-3 py-1.5 text-sm ${
              mood === m
                ? 'border-blue-600 bg-blue-600 text-white'
                : 'border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'
            }`}
          >
            {MOOD_LABELS[m]}
          </button>
        ))}
      </div>
      {withNote && (
        <label className="block text-sm">
          Note
          <textarea
            value={note}
            maxLength={MOOD_NOTE_MAX}
            rows={2}
            onChange={(e) => setNote(e.target.value)}
            onBlur={() => { if (note !== stored) setMood(ctx(), date, mood, note) }}
            className="mt-1 block w-full rounded border border-neutral-300 bg-transparent px-2 py-1 dark:border-neutral-700"
          />
        </label>
      )}
    </div>
  )
}

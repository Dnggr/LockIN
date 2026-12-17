import { usePrefsStore } from '../settings/prefsStore'

const LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
const NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** Day numbers in display order, from the Settings "Week starts on" choice. */
export function dayOrder(weekStart: 0 | 1): number[] {
  return [0, 1, 2, 3, 4, 5, 6].map((i) => (i + weekStart) % 7)
}

export function DayToggles({ days, onChange }: { days: number[]; onChange: (days: number[]) => void }) {
  const weekStart = usePrefsStore((s) => s.prefs.weekStart)
  return (
    <span className="flex gap-1">
      {dayOrder(weekStart).map((i) => {
        const l = LABELS[i]
        const on = days.includes(i)
        return (
          <button key={i} type="button" aria-label={NAMES[i]} aria-pressed={on}
            onClick={() => onChange(on ? days.filter((d) => d !== i) : [...days, i].sort((a, b) => a - b))}
            className={`size-8 rounded border text-sm ${on ? 'border-blue-600 bg-blue-600 text-white' : 'border-neutral-300 dark:border-neutral-700'}`}>
            {l}
          </button>
        )
      })}
    </span>
  )
}

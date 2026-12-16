const LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
const NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function DayToggles({ days, onChange }: { days: number[]; onChange: (days: number[]) => void }) {
  return (
    <span className="flex gap-1">
      {LABELS.map((l, i) => {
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

import { useState } from 'react'
import type { DateStr } from './dates'
import { dayOfWeek, daysRepeat, everyRepeat, MAX_EVERY, ruleOf, WEEK, WEEKDAYS, type Repeat, type Unit } from './repeat'

const OPTIONS: [value: string, label: string][] = [
  ['none', 'None'], ['daily', 'Daily'], [WEEKDAYS, 'Weekdays (Mon to Fri)'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['yearly', 'Yearly'],
  ['days', 'On certain days'], ['every', 'Every few days, weeks, months…'],
]
const UNITS: Unit[] = ['day', 'week', 'month', 'year']

/** The Repeat box, and under it what "certain days" and "every few" still need to know. */
export function RepeatField({ id, className, value, day, disabled, onChange }: {
  id: string
  className: string
  value: Repeat
  /** The task's day: the weekday to start from. */
  day: DateStr | null
  disabled: boolean
  onChange(repeat: Repeat): void
}) {
  const rule = ruleOf(value)
  // Chosen here: stays open while its values pass through ones that have a line of their own (Mon to Fri, every 1 week).
  const [picked, setPicked] = useState<string | null>(null)
  const kind = value === 'none' ? 'none' : picked ?? (OPTIONS.some(([v]) => v === value) ? value : rule?.days ? 'days' : 'every')
  const [text, setText] = useState(String(rule?.n ?? 2))
  const n = /^\d{1,2}$/.test(text.trim()) ? Number(text) : 0
  const unit = rule?.unit ?? 'week'
  const small = className.replace('w-full', 'w-auto')

  return (
    <>
      <select
        id={id}
        className={className}
        value={kind}
        disabled={disabled}
        onChange={(e) => {
          const next = e.target.value
          setPicked(next === 'days' || next === 'every' ? next : null)
          if (next === 'every') setText('2')
          onChange(next === 'every' ? '2 weeks' : next === 'days' ? (rule?.days ? value : daysRepeat([day ? dayOfWeek(day) : 1])) : (next as Repeat))
        }}
      >
        {OPTIONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
      </select>
      {kind === 'days' && rule?.days && (
        <div role="group" aria-label="Days" className="mt-2 grid grid-cols-7 gap-1">
          {WEEK.map(([d, name]) => {
            const on = rule.days!.includes(d)
            return (
              <button
                key={d}
                type="button"
                aria-pressed={on}
                // One day has to stay: no days would be no repeat.
                disabled={disabled || (on && rule.days!.length === 1)}
                onClick={() => onChange(daysRepeat(on ? rule.days!.filter((x) => x !== d) : [...rule.days!, d]))}
                className={`rounded border py-1.5 text-center text-xs ${on ? 'border-blue-600 bg-blue-600 text-white' : 'border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'}`}
              >
                {name}
              </button>
            )
          })}
        </div>
      )}
      {kind === 'every' && rule && (
        <>
          <div className="mt-1 flex items-center gap-2">
            <span>Every</span>
            <input
              aria-label="How many"
              aria-invalid={n < 1}
              inputMode="numeric"
              maxLength={2}
              disabled={disabled}
              value={text}
              onChange={(e) => {
                setText(e.target.value)
                const typed = /^\d{1,2}$/.test(e.target.value.trim()) ? Number(e.target.value) : 0
                if (typed >= 1) { setPicked('every'); onChange(everyRepeat(typed, unit)) }
              }}
              className={`${small} !w-14 text-center`}
            />
            <select
              aria-label="Unit"
              disabled={disabled}
              value={unit}
              onChange={(e) => { setPicked('every'); onChange(everyRepeat(rule.n, e.target.value as Unit)) }}
              className={small}
            >
              {UNITS.map((u) => <option key={u} value={u}>{rule.n === 1 ? u : `${u}s`}</option>)}
            </select>
          </div>
          {n < 1 && <p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">{`Enter 1 to ${MAX_EVERY}.`}</p>}
        </>
      )}
    </>
  )
}

import { useState } from 'react'
import { addDays, type DateStr } from '../tasks/dates'
import { field } from './Dialog'

/**
 * A date or time input that keeps what is being typed. The browser reports each step on the way (year 0002, no
 * minutes yet), so only a whole value is passed on; leaving the field shows the last one again.
 */
function Typed({ type, label, value, min, ok, onChange }: { type: 'date' | 'time'; label: string; value: string; min?: string; ok(v: string): boolean; onChange(v: string): void }) {
  const [text, setText] = useState(value)
  const [seen, setSeen] = useState(value)
  if (value !== seen) {
    setSeen(value)
    setText(value)
  }
  return (
    <input
      type={type}
      aria-label={label}
      className={`${field} min-w-0`}
      value={text}
      min={min}
      onChange={(e) => {
        setText(e.target.value)
        if (ok(e.target.value)) {
          setSeen(e.target.value)
          onChange(e.target.value)
        }
      }}
      onBlur={() => setText(value)}
    />
  )
}

export function DateField(props: { label: string; value: DateStr; min?: DateStr; onChange(d: DateStr): void }) {
  return <Typed type="date" {...props} ok={(d) => /^2[01]\d\d-\d\d-\d\d$/.test(d) && d < '2101' && addDays(d, 0) === d && (props.min === undefined || d >= props.min)} />
}
export function TimeField(props: { label: string; value: string; onChange(t: string): void }) {
  return <Typed type="time" {...props} ok={(t) => /^\d\d:\d\d$/.test(t)} />
}

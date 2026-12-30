import { useState } from 'react'
import type { DateStr } from '../tasks/dates'
import { dayOfWeek, WEEK } from '../tasks/repeat'
import { DateField } from './DateField'
import { field } from './Dialog'
import { formatRule, MAX_COUNT, newRule, nthFor, nthLabel, ruleLabel, type Rule } from './rrule'

const WORK = [1, 2, 3, 4, 5]
const whole = (text: string, max: number) => Math.min(max, Math.max(1, Math.floor(Number(text)) || 1))

/** The usual repeats as one list, and "Custom…" for the rest, as in Google Calendar. */
export function RuleField({ id, value, date, onChange }: { id: string; value: Rule | null; date: DateStr; onChange(rule: Rule | null): void }) {
  const presets: [string, Rule | null][] = [
    ['none', null],
    ['day', newRule('day')],
    ['week', newRule('week')],
    ['month', newRule('month')],
    ['nth', newRule('month', { nth: nthFor(date) })],
    ['year', newRule('year')],
    ['work', newRule('week', { days: WORK })],
  ]
  const same = (a: Rule | null, b: Rule | null) => {
    // "Every week" and "every week on" the day it is on are the same.
    const plain = (r: Rule) => formatRule({ ...r, wkst: 1, days: r.days?.length === 1 && r.days[0] === dayOfWeek(date) ? null : r.days })
    return a === null || b === null ? a === b : plain(a) === plain(b)
  }
  const preset = presets.find(([, r]) => same(r, value))?.[0]
  const [open, setOpen] = useState(preset === undefined)
  const custom = value !== null && (open || preset === undefined)
  const set = (patch: Partial<Rule>) => onChange({ ...(value ?? newRule('week')), ...patch })
  const days = value?.days ?? [dayOfWeek(date)]
  const ends = value?.until ? 'on' : value?.count ? 'after' : 'never'

  return (
    <div className="min-w-0 flex-1 space-y-2">
      <select
        id={id}
        className={`${field} w-full`}
        value={custom ? 'custom' : preset}
        onChange={(e) => {
          const key = e.target.value
          setOpen(key === 'custom')
          if (key === 'custom') onChange(value ?? newRule('week'))
          else onChange(presets.find(([k]) => k === key)![1])
        }}
      >
        {presets.map(([key, r]) => <option key={key} value={key}>{r ? ruleLabel(r, date) : 'Does not repeat'}</option>)}
        <option value="custom">Custom…</option>
      </select>
      {custom && (
        <div role="group" aria-label="Custom repeat" className="space-y-2 rounded border border-neutral-200 p-3 text-sm dark:border-neutral-700">
          <div className="flex items-center gap-2">
            Every
            <input type="number" aria-label="Every how many" min={1} max={99} value={value.every} onChange={(e) => set({ every: whole(e.target.value, 99) })} className={`${field} w-16`} />
            <select aria-label="Unit" value={value.freq} onChange={(e) => set({ freq: e.target.value as Rule['freq'], days: null, nth: null })} className={field}>
              {(['day', 'week', 'month', 'year'] as const).map((f) => <option key={f} value={f}>{value.every === 1 ? f : `${f}s`}</option>)}
            </select>
          </div>
          {value.freq === 'week' && (
            <div role="group" aria-label="On these days" className="flex flex-wrap gap-1">
              {WEEK.map(([d, name]) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={days.includes(d)}
                  // At least one day stays.
                  onClick={() => { const next = days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort(); if (next.length > 0) set({ days: next }) }}
                  className={`rounded-full border px-2 py-1 text-xs ${days.includes(d) ? 'border-blue-600 bg-blue-600 text-white' : 'border-neutral-300 dark:border-neutral-700'}`}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
          {value.freq === 'month' && (
            <select aria-label="On which day" className={field} value={value.nth ? 'nth' : 'day'} onChange={(e) => set({ nth: e.target.value === 'nth' ? nthFor(date) : null })}>
              <option value="day">On day {Number(date.slice(8))}</option>
              <option value="nth">On the {nthLabel(value.nth ?? nthFor(date))}</option>
            </select>
          )}
          <div className="flex flex-wrap items-center gap-2">
            Ends
            <select aria-label="Ends" className={field} value={ends} onChange={(e) => set({ until: e.target.value === 'on' ? date : null, count: e.target.value === 'after' ? 10 : null })}>
              <option value="never">never</option>
              <option value="on">on</option>
              <option value="after">after</option>
            </select>
            {ends === 'on' && <DateField label="Last day" value={value.until!} min={date} onChange={(until) => set({ until })} />}
            {ends === 'after' && (
              <>
                <input type="number" aria-label="How many times" min={1} max={MAX_COUNT} value={value.count!} onChange={(e) => set({ count: whole(e.target.value, MAX_COUNT) })} className={`${field} w-20`} />
                times
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

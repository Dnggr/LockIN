import { useState } from 'react'
import { ConfirmDelete } from '../motivation/ConfirmDelete'
import { type DateStr } from '../tasks/dates'
import { useToday } from '../tasks/useToday'
import { addEntry, createLog, trashEntry, updateEntry, updateLog } from './hoursRepo'
import { useHoursReady, useHoursStore } from './hoursStore'
import { activeOjtLog, entryHours, logSummary, type HoursEntry } from './ojtModel'

const input = 'rounded border border-neutral-300 bg-transparent px-2 py-1 dark:border-neutral-700'
const primary = 'rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-500 disabled:opacity-50'
const ghost = 'rounded border border-neutral-300 px-2 py-0.5 text-sm hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'
const ctx = () => useHoursStore.getState().ctx()
const hrs = (h: number) => `${h.toFixed(2)} h`

function fmtDate(d: DateStr): string {
  const [y, m, day] = d.split('-').map(Number)
  return new Date(y, m - 1, day).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}

const TIME = /^\d\d:\d\d$/
interface Draft { date: string; timeIn: string; timeOut: string; breakMin: string; work: string }
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const BREAK_MSG = 'The break is longer than the time worked.'
const OVERNIGHT_MSG = 'Time out is before time in. Is this an overnight shift?'

/** Time out earlier than time in: counted as past midnight, so ask first (M23). */
const isOvernight = (p: { timeIn: string; timeOut: string }) => toMin(p.timeOut) < toMin(p.timeIn)
/** Minutes from in to out, past midnight when out is earlier. */
const spanMin = (p: { timeIn: string; timeOut: string }) => (toMin(p.timeOut) - toMin(p.timeIn) + 1440) % 1440

function parseDraft(d: Draft, today: DateStr) {
  const n = Number(d.breakMin)
  const ok = d.date !== '' && d.date <= today && TIME.test(d.timeIn) && TIME.test(d.timeOut) && d.breakMin.trim() !== '' && Number.isInteger(n) && n >= 0 && n <= 600 && d.work.length <= 2000
  return ok ? { date: d.date, timeIn: d.timeIn, timeOut: d.timeOut, breakMin: n, work: d.work } : null
}

/** A break that eats the whole shift is a typo, not an entry. */
const breakTooLong = (p: ReturnType<typeof parseDraft>) => p !== null && p.breakMin > spanMin(p)

/** Shared by Add and Edit: the two checks above, and the overnight question that gates saving. */
function useEntryForm(draft: Draft, today: DateStr, save: (p: NonNullable<ReturnType<typeof parseDraft>>) => void) {
  const parsed = parseDraft(draft, today)
  const tooLong = breakTooLong(parsed)
  const [ask, setAsk] = useState(false)
  const submit = () => {
    if (!parsed || tooLong) return
    if (isOvernight(parsed) && !ask) { setAsk(true); return }
    setAsk(false)
    save(parsed)
  }
  return {
    ok: parsed !== null && !tooLong,
    ask,
    closeAsk: () => setAsk(false),
    submit,
    notice: (
      <>
        {draft.date > today && <p role="alert" className="w-full text-xs text-red-600 dark:text-red-400">Pick today or an earlier date.</p>}
        {tooLong && <p role="alert" className="w-full text-xs text-red-600 dark:text-red-400">{BREAK_MSG}</p>}
        {ask && (
          <div role="alert" className="flex w-full flex-wrap items-center gap-2 text-sm">
            <span>{OVERNIGHT_MSG}</span>
            <button type="button" className={ghost} onClick={submit}>Yes, overnight</button>
            <button type="button" className={ghost} onClick={() => setAsk(false)}>Fix times</button>
          </div>
        )}
      </>
    ),
  }
}

function EntryFields({ draft, setDraft, today }: { draft: Draft; setDraft: (d: Draft) => void; today: DateStr }) {
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value })
  return (
    <>
      <label className="text-sm">
        Date
        <input type="date" max={today} value={draft.date} onChange={set('date')} className={`${input} mt-1 block`} />
      </label>
      <label className="text-sm">
        Time in
        <input type="time" value={draft.timeIn} onChange={set('timeIn')} className={`${input} mt-1 block`} />
      </label>
      <label className="text-sm">
        Time out
        <input type="time" value={draft.timeOut} onChange={set('timeOut')} className={`${input} mt-1 block`} />
      </label>
      <label className="text-sm">
        Break (min)
        <input type="number" min={0} max={600} value={draft.breakMin} onChange={set('breakMin')} className={`${input} mt-1 block w-24`} />
      </label>
      <label className="w-full text-sm">
        What I did
        <textarea maxLength={2000} rows={2} value={draft.work} onChange={set('work')} className={`${input} mt-1 block w-full`} />
      </label>
    </>
  )
}

function AddEntry({ logId, today }: { logId: string; today: DateStr }) {
  const [draft, setDraftState] = useState<Draft>({ date: today, timeIn: '', timeOut: '', breakMin: '60', work: '' })
  const form = useEntryForm(draft, today, (p) => {
    addEntry(ctx(), { logId, ...p })
    setDraftState({ ...draft, timeIn: '', timeOut: '', work: '' })
  })
  // Any change to the entry withdraws the overnight question.
  const setDraft = (d: Draft) => { form.closeAsk(); setDraftState(d) }
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(ev) => {
        ev.preventDefault()
        form.submit()
      }}
    >
      <EntryFields draft={draft} setDraft={setDraft} today={today} />
      <button type="submit" disabled={!form.ok} className={primary}>Add entry</button>
      {form.notice}
    </form>
  )
}

function EntryRow({ e, today }: { e: HoursEntry; today: DateStr }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraftState] = useState<Draft>({ date: e.date, timeIn: e.timeIn, timeOut: e.timeOut, breakMin: String(e.breakMin), work: e.work })
  const form = useEntryForm(draft, today, (p) => {
    updateEntry(ctx(), e.id, p)
    setEditing(false)
  })
  const setDraft = (d: Draft) => { form.closeAsk(); setDraftState(d) }
  if (editing) {
    return (
      <li>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(ev) => {
            ev.preventDefault()
            form.submit()
          }}
        >
          <EntryFields draft={draft} setDraft={setDraft} today={today} />
          <button type="submit" disabled={!form.ok} className={primary}>Save</button>
          <button type="button" className={ghost} onClick={() => setEditing(false)}>Cancel</button>
          {form.notice}
        </form>
      </li>
    )
  }
  return (
    <li className="space-y-0.5 text-sm">
      <div className="flex items-center gap-x-3">
        <span className="tabular-nums">{e.timeIn}–{e.timeOut}</span>
        <span className="text-neutral-500">break {e.breakMin} min</span>
        <span className="tabular-nums">{hrs(entryHours(e))}</span>
        <span className="ml-auto flex items-center gap-2">
          <button type="button" className={ghost} aria-label={`Edit entry ${e.date}`} onClick={() => {
            setDraftState({ date: e.date, timeIn: e.timeIn, timeOut: e.timeOut, breakMin: String(e.breakMin), work: e.work })
            setEditing(true)
          }}>Edit</button>
          <ConfirmDelete label={`Delete entry ${e.date}`} onConfirm={() => trashEntry(ctx(), e.id)} />
        </span>
      </div>
      {e.work && <p className="whitespace-pre-wrap text-xs text-neutral-600 dark:text-neutral-400">{e.work}</p>}
    </li>
  )
}

/** Draft string so backspacing to empty does not snap back; commits a number above 0 on blur or Enter. */
function Target({ id, value }: { id: string; value: number }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft === null) return
    const n = Number(draft)
    if (draft.trim() !== '' && Number.isFinite(n) && n > 0 && n !== value) updateLog(ctx(), id, { targetHours: n })
    setDraft(null)
  }
  return (
    <label className="text-sm">
      Target hours
      <input type="number" min={1} step="any" value={draft ?? String(value)} className={`${input} mt-1 block w-28`}
        onChange={(e) => setDraft(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') commit() }} />
    </label>
  )
}

function CreateLog() {
  const [name, setName] = useState('OJT')
  const [target, setTarget] = useState('')
  const n = Number(target)
  const valid = name.trim() !== '' && target.trim() !== '' && Number.isFinite(n) && n > 0
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(ev) => {
        ev.preventDefault()
        if (valid) createLog(ctx(), { name, targetHours: n })
      }}
    >
      <label className="text-sm">
        Name
        <input maxLength={100} value={name} onChange={(e) => setName(e.target.value)} className={`${input} mt-1 block`} />
      </label>
      <label className="text-sm">
        Target hours
        <input type="number" min={1} step="any" value={target} onChange={(e) => setTarget(e.target.value)} className={`${input} mt-1 block w-28`} />
      </label>
      <button type="submit" disabled={!valid} className={primary}>Create log</button>
    </form>
  )
}

export function OjtLog() {
  const today = useToday()
  const ready = useHoursReady()
  const logs = useHoursStore((s) => s.logs)
  const entries = useHoursStore((s) => s.entries)
  const log = activeOjtLog(logs)

  if (!log) return ready ? <CreateLog /> : <p className="text-sm text-neutral-500">Loading…</p>

  const s = logSummary(log, entries, today)
  const mine = entries.filter((e) => e.logId === log.id && e.deletedAt === null).sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1))
  const finish = s.finish === null ? '—' : s.finish === 'done' ? 'Done' : fmtDate(s.finish)
  const stat = 'text-lg tabular-nums'
  const groups: { date: DateStr; hours: number; entries: HoursEntry[] }[] = []
  for (const e of mine) {
    const g = groups[groups.length - 1]
    if (g && g.date === e.date) { g.entries.push(e); g.hours += entryHours(e) }
    else groups.push({ date: e.date, hours: entryHours(e), entries: [e] })
  }
  const pct = Math.min(100, Math.floor((s.total / log.targetHours) * 100))
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-6">
        <div><div className="text-sm text-neutral-500">Total</div><div className={stat}>{hrs(s.total)}</div></div>
        <div><div className="text-sm text-neutral-500">Remaining</div><div className={stat}>{hrs(s.remaining)}</div></div>
        <div><div className="text-sm text-neutral-500">Estimated finish</div><div className={stat}>{finish}</div></div>
        <Target id={log.id} value={log.targetHours} />
      </div>
      <div className="space-y-1">
        <div role="progressbar" aria-label="OJT progress" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}
          className="h-2 w-full overflow-hidden rounded bg-neutral-200 dark:bg-neutral-800">
          <div className="fx-bar h-full bg-blue-600" style={{ width: `${pct}%` }} />
        </div>
        <p className="text-sm text-neutral-500">{pct}% of {log.targetHours} h</p>
      </div>
      <AddEntry logId={log.id} today={today} />
      <section aria-label="Hours per day" className="space-y-4">
        <h3 className="sr-only">Hours per day</h3>
        <ul className="space-y-4">
          {groups.map((g) => (
            <li key={g.date} className="space-y-2">
              <div className="flex items-baseline justify-between border-b border-neutral-200 pb-1 dark:border-neutral-800">
                <h4 className="font-semibold">{fmtDate(g.date)}</h4>
                <span className="tabular-nums">{hrs(g.hours)}</span>
              </div>
              <ul className="space-y-2">{g.entries.map((e) => <EntryRow key={e.id} e={e} today={today} />)}</ul>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

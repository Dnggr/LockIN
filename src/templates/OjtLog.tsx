import { useState } from 'react'
import { ConfirmDelete } from '../motivation/ConfirmDelete'
import { type DateStr } from '../tasks/dates'
import { useToday } from '../tasks/useToday'
import { addEntry, createLog, trashEntry, updateEntry, updateLog } from './hoursRepo'
import { useHoursReady, useHoursStore } from './hoursStore'
import { entryHours, logSummary, type HoursEntry } from './ojtModel'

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
function parseDraft(d: Draft) {
  const n = Number(d.breakMin)
  const ok = d.date !== '' && TIME.test(d.timeIn) && TIME.test(d.timeOut) && d.breakMin.trim() !== '' && Number.isInteger(n) && n >= 0 && n <= 600 && d.work.length <= 2000
  return ok ? { date: d.date, timeIn: d.timeIn, timeOut: d.timeOut, breakMin: n, work: d.work } : null
}

function EntryFields({ draft, setDraft }: { draft: Draft; setDraft: (d: Draft) => void }) {
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value })
  return (
    <>
      <label className="text-sm">
        Date
        <input type="date" value={draft.date} onChange={set('date')} className={`${input} mt-1 block`} />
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
  const [draft, setDraft] = useState<Draft>({ date: today, timeIn: '', timeOut: '', breakMin: '60', work: '' })
  const parsed = parseDraft(draft)
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(ev) => {
        ev.preventDefault()
        if (!parsed) return
        addEntry(ctx(), { logId, ...parsed })
        setDraft({ ...draft, timeIn: '', timeOut: '', work: '' })
      }}
    >
      <EntryFields draft={draft} setDraft={setDraft} />
      <button type="submit" disabled={!parsed} className={primary}>Add entry</button>
    </form>
  )
}

function EntryRow({ e }: { e: HoursEntry }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<Draft>({ date: e.date, timeIn: e.timeIn, timeOut: e.timeOut, breakMin: String(e.breakMin), work: e.work })
  const parsed = parseDraft(draft)
  if (editing) {
    return (
      <li>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(ev) => {
            ev.preventDefault()
            if (!parsed) return
            updateEntry(ctx(), e.id, parsed)
            setEditing(false)
          }}
        >
          <EntryFields draft={draft} setDraft={setDraft} />
          <button type="submit" disabled={!parsed} className={primary}>Save</button>
          <button type="button" className={ghost} onClick={() => setEditing(false)}>Cancel</button>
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
            setDraft({ date: e.date, timeIn: e.timeIn, timeOut: e.timeOut, breakMin: String(e.breakMin), work: e.work })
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
  const log = logs.filter((l) => l.deletedAt === null).sort((a, b) => a.createdAt - b.createdAt)[0]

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
              <ul className="space-y-2">{g.entries.map((e) => <EntryRow key={e.id} e={e} />)}</ul>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

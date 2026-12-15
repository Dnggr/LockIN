import { useEffect, useId, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { AUTOSAVE_DELAY_MS } from '../notes/autosaver'
import { usePrefsStore } from '../settings/prefsStore'
import { registerFlush } from '../sync/flushRegistry'
import { addDays, type DateStr } from './dates'
import { NoteLink, PRIORITY_NAMES } from './TaskRow'
import { createTask, trashTask, updateTask, type TaskInput } from './tasksRepo'
import { useTasksStore } from './tasksStore'
import { limitFor, needsSplit, suggestTarget, TITLE_MAX, validateTask, type Repeat, type Task } from './taskModel'

const CHIPS = [15, 25, 45, 60, 90] as const
const ESTIMATE_MSG = 'How long should this take? Dated tasks need an estimate.'
const TARGET_MSG = 'Target date must be on or before the deadline.'
const CUSTOM_MSG = 'Enter 1 to 1440 minutes.'
const LIMIT_MSG = 'Enter a whole number of minutes, 1 or more.'
const REPEATS: { value: Repeat; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
]

/** R7: dates, estimate and limit are written together, and only once valid. */
type Draft = Pick<Task, 'deadline' | 'targetDate' | 'estimateMin' | 'limitMin'>

const wholeIn = (text: string, min: number, max: number): number | null => {
  if (!/^\d+$/.test(text.trim())) return null
  const n = Number(text.trim())
  return n >= min && n <= max ? n : null
}

const field =
  'mt-1 block w-full rounded border border-neutral-300 bg-white px-3 py-2 text-neutral-900 disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100'
const button =
  'rounded border border-neutral-300 px-2.5 py-1 text-sm hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'

function Field({ label, id, children, note }: { label: string; id: string; children: ReactNode; note?: ReactNode }) {
  return (
    <div className="text-sm">
      <label htmlFor={id}>{label}</label>
      {children}
      {note}
    </div>
  )
}

const Err = ({ msg }: { msg: string | null }) =>
  msg ? <p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">{msg}</p> : null

/** The route id that opens an unsaved new-task draft (R7), e.g. /tasks/new?deadline=YYYY-MM-DD. */
export const NEW_TASK_ID = 'new'

const validDate = (d: string | null): d is DateStr => d !== null && /^\d{4}-\d{2}-\d{2}$/.test(d) && addDays(d, 0) === d

const blankTask = (deadline: DateStr | null, today: DateStr): Task => ({
  id: '', title: '', notes: '', priority: 0, deadline, targetDate: deadline ? suggestTarget(today, deadline) : null,
  estimateMin: null, limitMin: null, actualMin: null, status: 'open', reminderAt: null, repeat: 'none',
  pageId: null, seriesId: null, completedAt: null, updatedAt: 0, syncedAt: null, deletedAt: null,
})

export function TaskEditor({ taskId, tab, today, newDeadline = null }: { taskId: string; tab: string; today: DateStr; newDeadline?: string | null }) {
  const task = useTasksStore((s) => s.tasks.find((t) => t.id === taskId && t.deletedAt === null))
  if (taskId === NEW_TASK_ID) {
    return <EditorForm task={blankTask(validDate(newDeadline) ? newDeadline : null, today)} tab={tab} today={today} isNew />
  }
  // Not in the store (yet): render nothing. Calendar and notes deep-link here before the cache loads.
  if (!task) return null
  return <EditorForm task={task} tab={tab} today={today} />
}

function EditorForm({ task, tab, today, isNew = false }: { task: Task; tab: string; today: DateStr; isNew?: boolean }) {
  const navigate = useNavigate()
  const canGoBack = useLocation().key !== 'default'
  const pct = usePrefsStore((s) => s.prefs.parkinsonPct)
  const uid = useId()
  const ids = {
    title: `${uid}-title`, notes: `${uid}-notes`, priority: `${uid}-priority`, deadline: `${uid}-deadline`,
    target: `${uid}-target`, custom: `${uid}-custom`, limit: `${uid}-limit`, repeat: `${uid}-repeat`,
  }

  // Seeded once from the task (the editor is keyed by id); later snapshots must not wipe a half-typed draft.
  const [seed] = useState(task)
  const [title, setTitle] = useState(seed.title)
  const [titleError, setTitleError] = useState(false)
  const [notes, setNotes] = useState(seed.notes)
  const [draft, setDraft] = useState<Draft>({
    deadline: seed.deadline, targetDate: seed.targetDate, estimateMin: seed.estimateMin, limitMin: seed.limitMin,
  })
  const [draftError, setDraftError] = useState<string | null>(null)
  // A target the task already had, or one the user set or cleared, is never replaced by a suggestion.
  const [targetTouched, setTargetTouched] = useState(!isNew && seed.targetDate !== null)
  const [limitTouched, setLimitTouched] = useState(
    seed.limitMin !== null && seed.estimateMin !== null && seed.limitMin !== limitFor(seed.estimateMin, pct),
  )
  const [limitText, setLimitText] = useState(seed.limitMin === null ? '' : String(seed.limitMin))
  const [limitError, setLimitError] = useState(false)
  const seedCustom = seed.estimateMin !== null && !(CHIPS as readonly number[]).includes(seed.estimateMin)
  const [customOpen, setCustomOpen] = useState(seedCustom)
  const [customText, setCustomText] = useState(seedCustom ? String(seed.estimateMin) : '')
  const [customError, setCustomError] = useState(false)

  const ctx = () => useTasksStore.getState().ctx()
  // A new task is a draft (R7): priority and repeat are held here until Save creates it.
  const [extra, setExtra] = useState({ priority: seed.priority, repeat: seed.repeat })
  const save = (patch: Partial<TaskInput>) => updateTask(ctx(), task.id, patch)

  // Title and notes are saved once typing stops (spec §6), and flushed on close, delete, unmount,
  // when the page is hidden, and by flushAll (logout, desktop close).
  const pending = useRef<Partial<Pick<TaskInput, 'title' | 'notes'>>>({})
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const flushText = useRef(() => {})
  flushText.current = () => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    const patch = pending.current
    pending.current = {}
    if (Object.keys(patch).length > 0 && !isNew) save(patch)
  }
  const scheduleText = (patch: Partial<Pick<TaskInput, 'title' | 'notes'>>) => {
    pending.current = { ...pending.current, ...patch }
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = setTimeout(() => flushText.current(), AUTOSAVE_DELAY_MS)
  }
  useEffect(() => {
    const flush = () => flushText.current()
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush() }
    const unregister = registerFlush(flush)
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      unregister()
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onVisibility)
      flush()
    }
  }, [])

  const close = () => {
    flushText.current()
    // A draft opened from the calendar's "+" goes back to where it came from.
    if (isNew && canGoBack) navigate(-1)
    else navigate(`/tasks?tab=${tab}`)
  }

  /** Holds the draft; writes it (one updateTask) only when it is valid and differs from the task. */
  const commit = (next: Draft, blocked = limitError || customError) => {
    setDraft(next)
    // The title is validated and saved on its own.
    const err = validateTask({ ...next, title: 'title' })
    setDraftError(err)
    if (err || blocked || isNew) return
    const same = next.deadline === task.deadline && next.targetDate === task.targetDate
      && next.estimateMin === task.estimateMin && next.limitMin === task.limitMin
    if (same) return
    // R9: a repeat needs a date, so clearing the last one turns it off in the same write.
    const repeatOff = next.deadline === null && next.targetDate === null && task.repeat !== 'none'
    save(repeatOff ? { ...next, repeat: 'none' } : { ...next })
  }

  const setEstimate = (est: number | null, blocked = limitError && limitTouched) => {
    let limit = draft.limitMin
    let limitBlocked = blocked
    if (est === null) limit = null
    else if (!limitTouched || limit === null) limit = limitFor(est, pct)
    if (est === null || !limitTouched) {
      setLimitText(limit === null ? '' : String(limit))
      setLimitError(false)
      setLimitTouched(false)
      limitBlocked = false
    }
    commit({ ...draft, estimateMin: est, limitMin: limit }, limitBlocked)
  }

  const onChip = (n: number) => {
    setCustomOpen(false)
    setCustomError(false)
    setEstimate(draft.estimateMin === n && !customOpen ? null : n)
  }

  const onCustomOpen = () => {
    setCustomOpen(true)
    setCustomText(draft.estimateMin === null ? '' : String(draft.estimateMin))
  }

  const onCustom = (text: string) => {
    setCustomText(text)
    const n = wholeIn(text, 1, 1440)
    setCustomError(n === null)
    if (n !== null) setEstimate(n)
  }

  const onLimit = (text: string) => {
    setLimitText(text)
    setLimitTouched(true)
    const n = wholeIn(text, 1, Number.MAX_SAFE_INTEGER)
    setLimitError(n === null)
    if (n !== null) commit({ ...draft, limitMin: n }, customError)
  }

  /** Chrome reports '' while a date segment is half-erased: only a genuinely empty field is a clear. */
  const dateValue = (e: ChangeEvent<HTMLInputElement>): string | null =>
    e.target.validity.badInput ? null : e.target.value

  const onDeadline = (value: string) => {
    const deadline = value || null
    const targetDate = targetTouched ? draft.targetDate : deadline ? suggestTarget(today, deadline) : null
    commit({ ...draft, deadline, targetDate })
  }

  const onTarget = (value: string) => {
    setTargetTouched(true)
    commit({ ...draft, targetDate: value || null })
  }

  const onTitle = (value: string) => {
    setTitle(value)
    const empty = value.trim() === ''
    setTitleError(empty)
    if (isNew) return
    if (empty) {
      // Never save an empty title; drop a pending one so the last valid title is not overwritten either.
      delete pending.current.title
    } else {
      scheduleText({ title: value })
    }
  }

  const onDelete = () => {
    flushText.current()
    trashTask(ctx(), task.id)
    close()
  }

  const canCreate =
    validateTask({ title, ...draft }) === null && !limitError && !customError && draft.estimateMin !== null

  const onCreate = () => {
    if (!canCreate) return
    const id = createTask(ctx(), {
      title: title.trim(),
      notes,
      priority: extra.priority,
      repeat: hasDate ? extra.repeat : 'none',
      ...draft,
    })
    navigate(`/tasks/${id}?tab=${tab}`, { replace: true })
  }

  const hasDate = isNew ? draft.deadline !== null || draft.targetDate !== null : task.deadline !== null || task.targetDate !== null
  const suggested = !targetTouched && draft.targetDate !== null

  return (
    <aside
      aria-label="Task editor"
      className="w-full shrink-0 overflow-y-auto border-neutral-200 bg-white md:w-[26rem] md:border-l dark:border-neutral-800 dark:bg-neutral-950"
    >
      <div className="space-y-5 px-6 py-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Task</h2>
          <button type="button" onClick={close} className={button}>Close</button>
        </div>

        <Field label="Title" id={ids.title} note={<Err msg={titleError ? 'Title is required.' : null} />}>
          <input id={ids.title} className={field} value={title} maxLength={TITLE_MAX} onChange={(e) => onTitle(e.target.value)} />
        </Field>

        <Field label="Notes" id={ids.notes}>
          <textarea
            id={ids.notes}
            rows={4}
            className={field}
            value={notes}
            onChange={(e) => { setNotes(e.target.value); if (!isNew) scheduleText({ notes: e.target.value }) }}
          />
        </Field>

        <Field label="Priority" id={ids.priority}>
          <select
            id={ids.priority}
            className={field}
            value={isNew ? extra.priority : task.priority}
            onChange={(e) => {
              const priority = Number(e.target.value) as Task['priority']
              if (isNew) setExtra((x) => ({ ...x, priority }))
              else save({ priority })
            }}
          >
            {PRIORITY_NAMES.map((name, i) => <option key={name} value={i}>{name}</option>)}
          </select>
        </Field>

        <Field label="Deadline" id={ids.deadline}>
          <input id={ids.deadline} type="date" className={field} value={draft.deadline ?? ''} onChange={(e) => { const v = dateValue(e); if (v !== null) onDeadline(v) }} />
        </Field>

        <Field
          label="Target date"
          id={ids.target}
          note={
            <>
              {(suggested || draft.targetDate !== null) && (
                <div className="mt-1 flex items-center gap-2 text-xs text-neutral-500">
                  {suggested && <span>Suggested: halfway to the deadline</span>}
                  <button type="button" onClick={() => { setTargetTouched(true); commit({ ...draft, targetDate: null }) }} className="text-blue-600 hover:underline dark:text-blue-400">
                    No target
                  </button>
                </div>
              )}
              <Err msg={draftError === TARGET_MSG ? draftError : null} />
            </>
          }
        >
          <input id={ids.target} type="date" className={field} value={draft.targetDate ?? ''} onChange={(e) => { const v = dateValue(e); if (v !== null) onTarget(v) }} />
        </Field>

        <div className="text-sm">
          <span id={`${uid}-estimate`}>Estimate</span>
          <div role="group" aria-labelledby={`${uid}-estimate`} className="mt-1 flex flex-wrap gap-1.5">
            {CHIPS.map((n) => {
              const on = !customOpen && draft.estimateMin === n
              return (
                <button key={n} type="button" aria-pressed={on} onClick={() => onChip(n)} className={`${button} ${on ? 'border-blue-600 bg-blue-50 dark:bg-blue-950' : ''}`}>
                  {n} min
                </button>
              )
            })}
            <button type="button" aria-pressed={customOpen} onClick={onCustomOpen} className={`${button} ${customOpen ? 'border-blue-600 bg-blue-50 dark:bg-blue-950' : ''}`}>
              Custom
            </button>
          </div>
          {customOpen && (
            <div className="mt-2">
              <label htmlFor={ids.custom} className="text-xs">Custom minutes</label>
              <input id={ids.custom} inputMode="numeric" className={field} value={customText} onChange={(e) => onCustom(e.target.value)} />
              <Err msg={customError ? CUSTOM_MSG : null} />
            </div>
          )}
          <Err msg={draftError === ESTIMATE_MSG ? draftError : null} />
          {needsSplit(draft.estimateMin) && (
            <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">Over 90 minutes. Consider splitting it into smaller tasks.</p>
          )}
        </div>

        <Field label="Time limit (min)" id={ids.limit} note={<Err msg={limitError ? LIMIT_MSG : null} />}>
          <input
            id={ids.limit}
            inputMode="numeric"
            className={field}
            value={limitText}
            disabled={draft.estimateMin === null}
            onChange={(e) => onLimit(e.target.value)}
          />
        </Field>

        <Field label="Repeat" id={ids.repeat} note={hasDate ? null : <p className="mt-1 text-xs text-neutral-500">Set a date to repeat</p>}>
          <select
            id={ids.repeat}
            className={field}
            value={isNew ? (hasDate ? extra.repeat : 'none') : task.repeat}
            disabled={!hasDate}
            onChange={(e) => {
              const repeat = e.target.value as Repeat
              if (isNew) setExtra((x) => ({ ...x, repeat }))
              else save({ repeat })
            }}
          >
            {REPEATS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </Field>

        {task.pageId && <div><NoteLink pageId={task.pageId} /></div>}

        {isNew ? (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onCreate}
              disabled={!canCreate}
              className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-500 disabled:opacity-50"
            >
              Save
            </button>
            <button type="button" onClick={close} className={button}>Cancel</button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onDelete}
            className="rounded border border-red-500 px-3 py-1.5 text-sm text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950"
          >
            Delete
          </button>
        )}
      </div>
    </aside>
  )
}

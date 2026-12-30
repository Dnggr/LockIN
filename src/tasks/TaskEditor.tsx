import { useEffect, useId, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { AUTOSAVE_DELAY_MS } from '../notes/autosaver'
import { usePrefsStore } from '../settings/prefsStore'
import { registerFlush } from '../sync/flushRegistry'
import { isOnline } from '../sync/index'
import { addDays, type DateStr } from './dates'
import { StartButton } from '../focus/StartButton'
import { endTimerFor } from '../focus/timerStore'
import { fromLocalInput, toLocalInput } from '../reminders/reminderLabel'
import { SubtaskField } from './SubtaskField'
import { nextDay } from './repeat'
import { RepeatField } from './RepeatField'
import { dayLabel, NoteLink, PRIORITY_NAMES } from './TaskRow'
import { createTask, patchSubtask, restoreTask, trashTask, updateTask, type TaskInput } from './tasksRepo'
import { useTasksStore } from './tasksStore'
import { showToast } from '../ui/toast'
import { effectivePct, estimateRatio, learningMessage, limitFor, needsSplit, nextOccurrence, REMINDER_CLEARED, reminderAfterMove, suggestTarget, taskDay, TITLE_MAX, validateTask, type Repeat, type Subtask, type Subtasks, type Task } from './taskModel'

const CHIPS = [15, 25, 30, 45, 60, 90] as const
const ESTIMATE_MSG = 'How long should this take? Dated tasks need an estimate.'
const TARGET_MSG = 'Target date must be on or before the deadline.'
const CUSTOM_MSG = 'Enter 1 to 1440 minutes.'
const LIMIT_MSG = 'Enter a whole number of minutes, 1 or more.'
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
/** A date input reports each year prefix while typing (0002-…, 0020-…): only years 2000–2100 count. */
const fullDate = (d: string): d is DateStr => validDate(d) && d >= '2000' && d < '2101'
/** Not tomorrow, also on a Sunday: that one has its own button. */
const nextMonday = (today: DateStr) => nextDay(addDays(today, 1), { n: 1, unit: 'week', days: [1] }).date
const DATE_MSG = 'Enter a full date.'
const reminderShown = (ms: number | null) => (ms === null ? '' : toLocalInput(ms))

const blankTask = (deadline: DateStr | null, today: DateStr, title = ''): Task => ({
  id: '', title: title.slice(0, TITLE_MAX), notes: '', priority: 0, deadline, targetDate: deadline ? suggestTarget(today, deadline) : null,
  estimateMin: null, limitMin: null, actualMin: null, status: 'open', reminderAt: null, repeat: 'none',
  pageId: null, seriesId: null, completedAt: null, updatedAt: 0, syncedAt: null, deletedAt: null,
})

/**
 * In-app history to go back to. A replaced entry gets a new key, so replacing the first entry
 * passes `noBack` along (see `replaceState`).
 */
export function useCanGoBack(): boolean {
  const location = useLocation()
  return location.key !== 'default' && !(location.state as { noBack?: boolean } | null)?.noBack
}
export const replaceState = (canGoBack: boolean, created = false) => ({ noBack: !canGoBack, created })

/** Close: back to where the user came from, or to the list when the editor was opened directly. */
function useClose(tab: string) {
  const navigate = useNavigate()
  const canGoBack = useCanGoBack()
  return () => {
    if (canGoBack) navigate(-1)
    else navigate(`/tasks?tab=${tab}`)
  }
}

export function TaskEditor({ taskId, tab, today, newDeadline = null, newTitle = null }: {
  taskId: string; tab: string; today: DateStr; newDeadline?: string | null; newTitle?: string | null
}) {
  const task = useTasksStore((s) => s.tasks.find((t) => t.id === taskId && t.deletedAt === null))
  // Just deleted here: the task leaves the store before the route does; do not flash "not found".
  const [leaving, setLeaving] = useState(false)
  // Just created by Save: the store gets it a moment after the route changes.
  const created = Boolean((useLocation().state as { created?: boolean } | null)?.created)
  if (taskId === NEW_TASK_ID) {
    return <EditorForm task={blankTask(validDate(newDeadline) ? newDeadline : null, today, newTitle ?? '')} tab={tab} today={today} isNew />
  }
  if (!task) return <MissingTask tab={tab} quiet={leaving || created} />
  return <EditorForm task={task} tab={tab} today={today} onLeave={() => setLeaving(true)} />
}

/** Calendar and notes deep-link here before the cache loads: say "not found" only once that is final. */
function MissingTask({ tab, quiet }: { tab: string; quiet: boolean }) {
  const close = useClose(tab)
  const final = useTasksStore((s) => s.loaded && (s.serverSynced || !isOnline())) && !quiet
  return (
    <aside
      aria-label="Missing task"
      className="fx-panel w-full shrink-0 border-neutral-200 bg-white md:w-[26rem] md:border-l dark:border-neutral-800 dark:bg-neutral-950"
    >
      <div className={`flex items-center px-6 py-6 ${final ? 'justify-between' : 'justify-end'}`}>
        {final && <h2 className="text-lg font-semibold">Task not found</h2>}
        <button type="button" onClick={close} className={button}>Close</button>
      </div>
    </aside>
  )
}

type DraftKey = keyof Draft
const DRAFT_KEYS: DraftKey[] = ['deadline', 'targetDate', 'estimateMin', 'limitMin']
type Stored = Draft & Pick<Task, 'title' | 'notes'>
const storedOf = (t: Task): Stored => ({
  title: t.title, notes: t.notes, deadline: t.deadline, targetDate: t.targetDate, estimateMin: t.estimateMin, limitMin: t.limitMin,
})
type DateKey = 'deadline' | 'targetDate'

function EditorForm({ task, tab, today, isNew = false, onLeave }: { task: Task; tab: string; today: DateStr; isNew?: boolean; onLeave?: () => void }) {
  const navigate = useNavigate()
  const canGoBack = useCanGoBack()
  const goBack = useClose(tab)
  // §5.5.5: once tasks usually overrun their estimate, the limit stops tightening.
  const ratio = useTasksStore((s) => estimateRatio(s.tasks))
  const pct = effectivePct(usePrefsStore((s) => s.prefs.parkinsonPct), ratio)
  const learning = learningMessage(ratio)
  const uid = useId()
  const ids = {
    title: `${uid}-title`, reminder: `${uid}-reminder`, notes: `${uid}-notes`, priority: `${uid}-priority`, deadline: `${uid}-deadline`,
    target: `${uid}-target`, custom: `${uid}-custom`, limit: `${uid}-limit`, repeat: `${uid}-repeat`, start: `${uid}-start`,
  }

  // Seeded from the task (the editor is keyed by id). Later snapshots update only fields the user
  // has not changed (see "Another device" below), so a half-typed draft is never wiped.
  const [seed] = useState(task)
  const [seen, setSeen] = useState<Stored>(() => storedOf(seed))
  const [title, setTitle] = useState(seed.title)
  const [titleError, setTitleError] = useState(false)
  const [notes, setNotes] = useState(seed.notes)
  const [draft, setDraftState] = useState<Draft>({
    deadline: seed.deadline, targetDate: seed.targetDate, estimateMin: seed.estimateMin, limitMin: seed.limitMin,
  })
  const [draftError, setDraftError] = useState<string | null>(null)
  // A target the task already had, or one the user set or cleared, is never replaced by a suggestion.
  const [targetTouched, setTargetTouched] = useState(!isNew && seed.targetDate !== null)
  const [limitTouched, setLimitTouched] = useState(
    seed.limitMin !== null && seed.estimateMin !== null && seed.limitMin !== limitFor(seed.estimateMin, pct),
  )
  const [limitText, setLimitText] = useState(seed.limitMin === null ? '' : String(seed.limitMin))
  const [limitError, setLimitErrorState] = useState(false)
  const seedCustom = seed.estimateMin !== null && !(CHIPS as readonly number[]).includes(seed.estimateMin)
  const [customOpen, setCustomOpen] = useState(seedCustom)
  const [customText, setCustomText] = useState(seedCustom ? String(seed.estimateMin) : '')
  const [customError, setCustomErrorState] = useState(false)
  // A date being typed that is not a full date yet (e.g. year 0020): shown, never saved.
  const [rawDate, setRawDate] = useState<Partial<Record<DateKey, string>>>({})
  const [dateError, setDateError] = useState<Partial<Record<DateKey, boolean>>>({})

  // Refs mirror what a flush reads, so a flush in the same handler as a change sees the change.
  const draftRef = useRef(draft)
  const errRef = useRef({ limit: false, custom: false })
  const taskRef = useRef(task)
  taskRef.current = task
  const setDraft = (next: Draft) => {
    draftRef.current = next
    setDraftState(next)
  }
  const setLimitError = (b: boolean) => { errRef.current.limit = b; setLimitErrorState(b) }
  const setCustomError = (b: boolean) => { errRef.current.custom = b; setCustomErrorState(b) }

  // The pending patch (see flush below): title, notes, priority, repeat, and the draft keys the user changed.
  const pending = useRef<Partial<TaskInput>>({})
  const draftKeys = useRef(new Set<DraftKey>())

  // Another device changed the task: take its value for every field the user has not changed here.
  const stored = storedOf(task)
  if (!isNew && (Object.keys(stored) as (keyof Stored)[]).some((k) => stored[k] !== seen[k])) {
    const changed = (k: keyof Stored) => stored[k] !== seen[k]
    // A pending value equal to the old stored one (typed, then undone) must not write it back.
    if (changed('title') && title === seen.title && !titleError) {
      setTitle(stored.title)
      delete pending.current.title
    }
    if (changed('notes') && notes === seen.notes) {
      setNotes(stored.notes)
      delete pending.current.notes
    }
    const dirty: Record<DraftKey, boolean> = {
      deadline: rawDate.deadline !== undefined,
      targetDate: rawDate.targetDate !== undefined,
      estimateMin: customError,
      limitMin: limitError,
    }
    const next = { ...draft }
    let adopted = false
    for (const k of DRAFT_KEYS) {
      if (changed(k) && draft[k] === seen[k] && !dirty[k]) {
        Object.assign(next, { [k]: stored[k] })
        adopted = true
      }
    }
    if (adopted) {
      setDraft(next)
      setDraftError(validateTask({ ...next, title: 'title' }))
      if (next.targetDate !== draft.targetDate && next.targetDate !== null) setTargetTouched(true)
      if (next.estimateMin !== draft.estimateMin) {
        const custom = next.estimateMin !== null && !(CHIPS as readonly number[]).includes(next.estimateMin)
        setCustomOpen(custom)
        setCustomText(custom ? String(next.estimateMin) : '')
      }
      if (next.limitMin !== draft.limitMin) setLimitText(next.limitMin === null ? '' : String(next.limitMin))
      if (next.limitMin !== draft.limitMin || next.estimateMin !== draft.estimateMin) {
        setLimitTouched(next.limitMin !== null && next.estimateMin !== null && next.limitMin !== limitFor(next.estimateMin, pct))
      }
    }
    setSeen(stored)
  }

  const ctx = () => useTasksStore.getState().ctx()
  // A new task is a draft (R7): priority, repeat and subtasks are held here until Save creates it.
  const [extra, setExtra] = useState({ priority: seed.priority, repeat: seed.repeat, reminderAt: seed.reminderAt, startTime: null as string | null, subtasks: {} as Subtasks })

  // The reminder as typed (F1). The input reports every segment while a time is typed (editing
  // 09:00 to 11:45 passes 01:00), so it is saved only on blur or Enter, and only once complete.
  const [reminderText, setReminderText] = useState(() => reminderShown(seed.reminderAt))
  const [reminderError, setReminderError] = useState(false)
  const [reminderSeen, setReminderSeen] = useState(seed.reminderAt)
  // The last value written here or seen stored: Enter then blur writes once.
  const lastReminder = useRef(seed.reminderAt)
  const storedReminder = isNew ? extra.reminderAt : task.reminderAt
  if (storedReminder !== reminderSeen) {
    // Another device (or a repeat) moved it: show that unless a reminder is being typed here.
    if (reminderText === reminderShown(reminderSeen)) setReminderText(reminderShown(storedReminder))
    setReminderSeen(storedReminder)
    lastReminder.current = storedReminder
  }

  // One pending patch, written once typing stops (spec §6) and flushed on close, delete, unmount,
  // when the page is hidden, and by flushAll (logout, desktop close). Title and notes are written
  // as typed; the R7 draft fields only once the whole draft is valid, and only those the user
  // changed (plus a limit or target that followed them) and that differ from the stored task.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const flush = useRef(() => {})
  flush.current = () => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    if (isNew) return
    const t = taskRef.current
    const patch: Partial<TaskInput> = pending.current
    pending.current = {}
    const d = draftRef.current
    const blocked = errRef.current.limit || errRef.current.custom
    if (draftKeys.current.size > 0 && !blocked && validateTask({ ...d, title: 'title' }) === null) {
      for (const k of draftKeys.current) if (d[k] !== t[k]) Object.assign(patch, { [k]: d[k] })
      draftKeys.current.clear()
    }
    if (Object.keys(patch).length === 0) return
    // Q-4: a new day for the task moves its reminder by the same days, keeping the clock time.
    if (('deadline' in patch || 'targetDate' in patch) && !('reminderAt' in patch)) {
      const moved = reminderAfterMove(t.reminderAt, taskDay(t), taskDay({
        deadline: 'deadline' in patch ? (patch.deadline as DateStr | null) : t.deadline,
        targetDate: 'targetDate' in patch ? (patch.targetDate as DateStr | null) : t.targetDate,
      }))
      if (moved !== t.reminderAt) {
        patch.reminderAt = moved
        if (moved === null) showToast(REMINDER_CLEARED)
      }
    }
    // R9: a repeat needs a date, so clearing the last one turns it off in the same write.
    const deadline = 'deadline' in patch ? patch.deadline : t.deadline
    const targetDate = 'targetDate' in patch ? patch.targetDate : t.targetDate
    if (deadline === null && targetDate === null && (patch.repeat ?? t.repeat) !== 'none') patch.repeat = 'none'
    updateTask(ctx(), t.id, patch)
  }
  const schedule = () => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = setTimeout(() => flush.current(), AUTOSAVE_DELAY_MS)
  }
  /** Clicks and selects are one deliberate change each: written at once, with anything pending. */
  const saveNow = (patch: Partial<TaskInput>) => {
    pending.current = { ...pending.current, ...patch }
    flush.current()
  }
  useEffect(() => {
    const flushNow = () => flush.current()
    const onVisibility = () => { if (document.visibilityState === 'hidden') flushNow() }
    const unregister = registerFlush(flushNow)
    window.addEventListener('pagehide', flushNow)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      unregister()
      window.removeEventListener('pagehide', flushNow)
      document.removeEventListener('visibilitychange', onVisibility)
      flushNow()
    }
  }, [])

  const close = () => {
    flush.current()
    goBack()
  }

  /** Holds the draft; the changed fields are written with the pending patch once it is valid. */
  const commit = (next: Draft, keys: DraftKey[], now = false) => {
    setDraft(next)
    // The title is validated and saved on its own.
    setDraftError(validateTask({ ...next, title: 'title' }))
    for (const k of keys) draftKeys.current.add(k)
    if (now) flush.current()
    else schedule()
  }

  const setEstimate = (est: number | null, now: boolean) => {
    let limit = draft.limitMin
    if (est === null) limit = null
    else if (!limitTouched || limit === null) limit = limitFor(est, pct)
    if (est === null || !limitTouched) {
      setLimitText(limit === null ? '' : String(limit))
      setLimitError(false)
      setLimitTouched(false)
    }
    commit({ ...draft, estimateMin: est, limitMin: limit }, ['estimateMin', 'limitMin'], now)
  }

  const onChip = (n: number) => {
    setCustomOpen(false)
    setCustomError(false)
    setEstimate(draft.estimateMin === n && !customOpen ? null : n, true)
  }

  const onCustomOpen = () => {
    setCustomOpen(true)
    setCustomText(draft.estimateMin === null ? '' : String(draft.estimateMin))
  }

  const onCustom = (text: string) => {
    setCustomText(text)
    const n = wholeIn(text, 1, 1440)
    setCustomError(n === null)
    if (n !== null) setEstimate(n, false)
  }

  const onLimit = (text: string) => {
    setLimitText(text)
    setLimitTouched(true)
    const n = wholeIn(text, 1, Number.MAX_SAFE_INTEGER)
    setLimitError(n === null)
    if (n !== null) commit({ ...draft, limitMin: n }, ['limitMin'])
  }

  const onDeadline = (value: string) => {
    const deadline = value || null
    const targetDate = targetTouched ? draft.targetDate : deadline ? suggestTarget(today, deadline) : null
    if (!targetTouched) setRawDate((r) => ({ ...r, targetDate: undefined }))
    commit({ ...draft, deadline, targetDate }, targetTouched ? ['deadline'] : ['deadline', 'targetDate'])
  }

  const onTarget = (value: string) => {
    setTargetTouched(true)
    commit({ ...draft, targetDate: value || null }, ['targetDate'])
  }

  const onDateInput = (key: DateKey, e: ChangeEvent<HTMLInputElement>) => {
    // Chrome reports '' while a date segment is half-erased: only a genuinely empty field is a clear.
    if (e.target.validity.badInput) return
    const value = e.target.value
    setDateError((x) => ({ ...x, [key]: false }))
    if (value !== '' && !fullDate(value)) {
      if (key === 'targetDate') setTargetTouched(true)
      setRawDate((r) => ({ ...r, [key]: value }))
      return
    }
    setRawDate((r) => ({ ...r, [key]: undefined }))
    if (key === 'deadline') onDeadline(value)
    else onTarget(value)
  }
  const onDateBlur = (key: DateKey) => {
    if (rawDate[key] !== undefined) setDateError((x) => ({ ...x, [key]: true }))
  }
  /** A day in one tap: what was half-typed in the date box is dropped. */
  const pickTarget = (day: DateStr) => {
    setDateError((x) => ({ ...x, targetDate: false }))
    setRawDate((r) => ({ ...r, targetDate: undefined }))
    onTarget(day)
  }
  const dateShown = (key: DateKey) => rawDate[key] ?? draft[key] ?? ''

  const onTitle = (value: string) => {
    setTitle(value)
    const empty = value.trim() === ''
    setTitleError(empty)
    if (isNew) return
    if (empty) {
      // Never save an empty title; drop a pending one so the last valid title is not overwritten either.
      delete pending.current.title
    } else {
      pending.current.title = value
      schedule()
    }
  }

  const onDelete = () => {
    flush.current()
    onLeave?.()
    // A timer running for this task ends as Stop does (F2b): the time is kept.
    endTimerFor(task.id)
    const id = task.id
    trashTask(ctx(), id)
    showToast('Task deleted', { action: { label: 'Undo', run: () => restoreTask(ctx(), id) } })
    goBack()
  }

  const canCreate =
    validateTask({ title, ...draft }) === null && !limitError && !customError && draft.estimateMin !== null && !reminderError

  const onCreate = () => {
    if (!canCreate) return
    const typedReminder = fromLocalInput(reminderText)
    const id = createTask(ctx(), {
      title: title.trim(),
      notes,
      priority: extra.priority,
      // Save clicked straight from the field (no blur): a complete typed reminder counts.
      reminderAt: typedReminder !== null && typedReminder > Date.now() ? typedReminder : extra.reminderAt,
      repeat: hasDate ? extra.repeat : 'none',
      ...(hasDate && extra.startTime ? { startTime: extra.startTime } : {}),
      ...(Object.keys(extra.subtasks).length > 0 ? { subtasks: extra.subtasks } : {}),
      ...draft,
    })
    navigate(`/tasks/${id}?tab=${tab}`, { replace: true, state: replaceState(canGoBack, true) })
  }

  const setReminder = (value: number | null) => {
    if (isNew) setExtra((x) => ({ ...x, reminderAt: value }))
    else saveNow({ reminderAt: value })
  }
  const clearReminder = () => {
    setReminderText('')
    setReminderError(false)
    if (lastReminder.current === null) return
    lastReminder.current = null
    setReminder(null)
  }
  /** Blur or Enter: a full value that differs is saved; '' or a half-typed value is no change. */
  const commitReminder = () => {
    const ms = fromLocalInput(reminderText)
    if (ms === null) {
      setReminderError(false)
      setReminderText(reminderShown(storedReminder))
      return
    }
    if (ms === lastReminder.current) return
    // A time that has passed can never fire: say so, and keep what was typed.
    if (ms <= Date.now()) {
      setReminderError(true)
      return
    }
    lastReminder.current = ms
    setReminder(ms)
  }

  // Repeat needs a date both in the draft and (for a saved task) in what a flush would leave stored.
  const draftHasDate = draft.deadline !== null || draft.targetDate !== null
  const hasDate = isNew ? draftHasDate : draftHasDate && (task.deadline !== null || task.targetDate !== null)
  const repeat: Repeat = hasDate ? (isNew ? extra.repeat : task.repeat) : 'none'
  const setRepeat = (value: Repeat) => {
    if (isNew) setExtra((x) => ({ ...x, repeat: value }))
    else saveNow({ repeat: value })
  }
  const onSubtask = (id: string, patch: Partial<Subtask> | null) => {
    if (!isNew) return patchSubtask(ctx(), task.id, id, patch)
    setExtra((x) => {
      const { [id]: was, ...others } = x.subtasks
      return { ...x, subtasks: patch ? { ...x.subtasks, [id]: { ...was, ...patch } as Subtask } : others }
    })
  }
  const after = nextOccurrence({ ...task, ...draft, repeat }, today)?.data
  const next = after ? taskDay(after) : null
  const suggested = !targetTouched && draft.targetDate !== null

  return (
    <aside
      aria-label="Task editor"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented || e.nativeEvent.isComposing) return
        e.preventDefault()
        close()
      }}
      className="fx-panel w-full shrink-0 overflow-y-auto border-neutral-200 bg-white md:w-[26rem] md:border-l dark:border-neutral-800 dark:bg-neutral-950"
    >
      <div className="space-y-5 px-6 py-6">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex-1 text-lg font-semibold">Task</h2>
          {!isNew && <StartButton task={task} />}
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
            onChange={(e) => {
              setNotes(e.target.value)
              if (!isNew) { pending.current.notes = e.target.value; schedule() }
            }}
          />
        </Field>

        <SubtaskField subtasks={isNew ? extra.subtasks : task.subtasks} onPatch={onSubtask} />

        <Field label="Priority" id={ids.priority}>
          <select
            id={ids.priority}
            className={field}
            value={isNew ? extra.priority : task.priority}
            onChange={(e) => {
              const priority = Number(e.target.value) as Task['priority']
              if (isNew) setExtra((x) => ({ ...x, priority }))
              else saveNow({ priority })
            }}
          >
            {PRIORITY_NAMES.map((name, i) => <option key={name} value={i}>{name}</option>)}
          </select>
        </Field>

        <Field label="Remind me" id={ids.reminder} note={<Err msg={reminderError ? 'Pick a time in the future.' : null} />}>
          <div className="flex gap-2">
            <input
              id={ids.reminder}
              type="datetime-local"
              className={field}
              value={reminderText}
              onChange={(e) => { setReminderText(e.target.value); setReminderError(false) }}
              onBlur={commitReminder}
              onKeyDown={(e) => { if (e.key === 'Enter') commitReminder() }}
            />
            {/* No blur first: a half-typed time must not be saved just before the clear. */}
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={clearReminder} className={button}>Clear</button>
          </div>
        </Field>

        <Field label="Deadline" id={ids.deadline} note={<Err msg={dateError.deadline ? DATE_MSG : null} />}>
          <input id={ids.deadline} type="date" className={field} value={dateShown('deadline')} onChange={(e) => onDateInput('deadline', e)} onBlur={() => onDateBlur('deadline')} />
        </Field>

        <Field
          label="Target date"
          id={ids.target}
          note={
            <>
              <div role="group" aria-label="Pick a target date" className="mt-1.5 flex flex-wrap gap-1.5">
                {([['Today', today], ['Tomorrow', addDays(today, 1)], ['Next Monday', nextMonday(today)]] as const).map(([name, day]) => (
                  <button key={name} type="button" aria-pressed={draft.targetDate === day} onClick={() => pickTarget(day)} className={`${button} ${draft.targetDate === day ? 'border-blue-600 bg-blue-50 dark:bg-blue-950' : ''}`}>
                    {name}
                  </button>
                ))}
              </div>
              {(suggested || dateShown('targetDate') !== '') && (
                <div className="mt-1 flex items-center gap-2 text-xs text-neutral-500">
                  {suggested && <span>Suggested: halfway to the deadline</span>}
                  <button type="button" onClick={() => {
                      setTargetTouched(true)
                      setRawDate((r) => ({ ...r, targetDate: undefined }))
                      commit({ ...draft, targetDate: null }, ['targetDate'], true)
                    }} className="text-blue-600 hover:underline dark:text-blue-400">
                    Clear target
                  </button>
                </div>
              )}
              <Err msg={dateError.targetDate ? DATE_MSG : null} />
              <Err msg={draftError === TARGET_MSG ? draftError : null} />
            </>
          }
        >
          <input id={ids.target} type="date" className={field} value={dateShown('targetDate')} onChange={(e) => onDateInput('targetDate', e)} onBlur={() => onDateBlur('targetDate')} />
        </Field>

        {hasDate && (
          <Field label="Start time" id={ids.start} note={<p className="mt-1 text-xs text-neutral-500">Shows it at that hour in the calendar, as long as its estimate.</p>}>
            {/* Written on leaving the field: while a time is typed, each step on the way is a time too. */}
            <input
              key={(isNew ? extra.startTime : task.startTime) ?? ''}
              id={ids.start}
              type="time"
              className={field}
              defaultValue={(isNew ? extra.startTime : task.startTime) ?? ''}
              onBlur={(e) => {
                const startTime = e.target.value || null
                if (startTime === ((isNew ? extra.startTime : task.startTime) ?? null)) return
                if (isNew) setExtra((x) => ({ ...x, startTime }))
                else saveNow({ startTime })
              }}
            />
          </Field>
        )}

        <Field
          label="Repeat"
          id={ids.repeat}
          note={!hasDate ? <p className="mt-1 text-xs text-neutral-500">Set a date to repeat</p>
            : next && <p className="mt-1 text-xs text-neutral-500">Next after this one: {dayLabel(next, today)}</p>}
        >
          <RepeatField id={ids.repeat} className={field} value={repeat} day={taskDay(draft)} disabled={!hasDate} onChange={setRepeat} />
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
            <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">Over 90 minutes. Consider splitting it: add subtasks above.</p>
          )}
        </div>

        <Field
          label="Time limit (min)"
          id={ids.limit}
          note={
            <>
              <Err msg={limitError ? LIMIT_MSG : null} />
              {learning && <p className="mt-1 text-xs text-neutral-500">{learning}</p>}
            </>
          }
        >
          <input
            id={ids.limit}
            inputMode="numeric"
            className={field}
            value={limitText}
            disabled={draft.estimateMin === null}
            onChange={(e) => onLimit(e.target.value)}
          />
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

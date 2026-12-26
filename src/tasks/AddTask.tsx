import { useEffect, useMemo, useState, type Ref } from 'react'
import { addTaskFromText, type Landed } from './addTaskFromText'
import type { DateStr } from './dates'
import { futureReminder, quickLabel, quickParse } from './quickParse'

const NAMES: Record<Landed, string> = { today: 'Today', upcoming: 'Upcoming', nodate: 'No date' }

/** The Add a task box: shows what it reads in the text, and says where the task went unless `here` is that list. */
export function AddTask({ inputRef, today, here }: { inputRef?: Ref<HTMLInputElement>; today: DateStr; here: string }) {
  const [draft, setDraft] = useState('')
  // Counts quick adds; non-zero shows the note. Each add restarts the 3 s timer.
  const [added, setAdded] = useState<{ n: number; tab: Landed } | null>(null)
  // What was read (date, repeat, priority) and dismissed with x; it stays dismissed until something else is read.
  const [ignored, setIgnored] = useState<string | null>(null)
  const parsed = useMemo(() => quickParse(draft, new Date()), [draft])
  const parsedKey = parsed.date === null && parsed.priority === 0 ? null : `${parsed.matched}|${parsed.date}|${parsed.time}|${parsed.priority}`
  const detected = parsedKey !== null && parsedKey !== ignored ? parsed : null
  // A time already past today gets no reminder, so the chip does not promise one.
  const reminderAt = detected?.date && detected.time ? futureReminder(detected.date, detected.time, Date.now()) : null
  const shown = detected && reminderAt === null && detected.time ? { ...detected, time: null } : detected

  useEffect(() => {
    if (added === null) return
    const t = setTimeout(() => setAdded(null), 3000)
    return () => clearTimeout(t)
  }, [added])

  const quickAdd = () => {
    const typed = draft.trim()
    if (!typed) return
    // detected is null when nothing was read or the user dismissed it: then the text stays as typed.
    const { landed } = addTaskFromText(typed, { parse: detected !== null })
    setDraft('')
    setIgnored(null)
    setAdded((a) => ({ n: (a?.n ?? 0) + 1, tab: landed }))
  }

  return (
    <div>
      <input
        ref={inputRef}
        aria-label="Add a task"
        placeholder="Add a task, like: Gym every monday 7am !high"
        value={draft}
        onChange={(e) => { setDraft(e.target.value); if (e.target.value === '') setIgnored(null) }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            quickAdd()
          }
        }}
        className="block w-full rounded border border-neutral-300 bg-white px-3 py-2 dark:border-neutral-700 dark:bg-neutral-900"
      />
      <div aria-live="polite">
        {shown && (
          <span
            aria-label={shown.date ? 'Detected date' : 'Detected priority'}
            role="group"
            className="mt-1.5 inline-flex items-center gap-1 rounded-2xl border border-blue-300 bg-blue-50 py-0 pl-2.5 pr-0.5 text-sm text-blue-900 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-200"
          >
            {quickLabel(shown, today)}
            <button
              type="button"
              aria-label={shown.date ? 'Ignore date' : 'Ignore priority'}
              onClick={() => setIgnored(parsedKey)}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full hover:bg-blue-200 dark:hover:bg-blue-900"
            >
              ×
            </button>
          </span>
        )}
      </div>
      <p aria-live="polite" className="mt-1 h-5 text-sm text-neutral-500">
        {added !== null && added.tab !== here ? <span className="fx-toast">Added to {NAMES[added.tab]}</span> : ''}
      </p>
    </div>
  )
}

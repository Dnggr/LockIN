import { useMemo, useState } from 'react'
import { field } from './Dialog'
import { parsedLabel, parseEvent, type Parsed } from './parseEvent'

/** "Lunch with Ana friday 12-1pm" and Enter. Without a day or a time it opens the full form with the text as title. */
export function QuickEvent({ onAdd, onOpen }: { onAdd(p: Parsed): void; onOpen(title: string): void }) {
  const [text, setText] = useState('')
  const parsed = useMemo(() => (text.trim() ? parseEvent(text, new Date()) : null), [text])
  return (
    <form
      className="relative shrink-0"
      onSubmit={(e) => {
        e.preventDefault()
        if (!text.trim()) return
        // Read again: it may have been typed before midnight.
        const now = parseEvent(text, new Date())
        if (now) onAdd(now)
        else onOpen(text.trim())
        setText('')
      }}
    >
      <input aria-label="Quick add an event" placeholder="Lunch with Ana friday 12-1pm" value={text} onChange={(e) => setText(e.target.value)} className={`${field} w-full`} />
      {text.trim() && (
        <p role="status" className="absolute left-0 top-full z-30 mt-1 max-w-full rounded border border-neutral-200 bg-white px-2 py-1 text-xs shadow dark:border-neutral-700 dark:bg-neutral-900">
          {parsed ? <><b>{parsed.title}</b>: {parsedLabel(parsed)}. Enter to add.</> : 'Enter to choose the day and time.'}
        </p>
      )}
    </form>
  )
}

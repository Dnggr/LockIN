import { useState } from 'react'
import { saveFile } from '../account/saveExport'
import { showToast } from '../ui/toast'
import { calendarOf, TASKS_ID, type Calendar } from './calendars'
import { ColorPicker } from './ColorPicker'
import { COLOR_IDS, type ColorId } from './colors'
import { deleteCalendar } from './commit'
import { btn, Dialog, field, main } from './Dialog'
import { newCalendarId, saveCalendar } from './eventsRepo'
import { useEventsStore } from './eventsStore'
import { toIcs } from './ics'

/** Null: a new calendar. */
export function CalendarDialog({ calendar, onClose }: { calendar: Calendar | null; onClose(): void }) {
  const calendars = useEventsStore((s) => s.calendars)
  const events = useEventsStore((s) => s.events)
  const [name, setName] = useState(calendar?.name ?? '')
  const [color, setColor] = useState<ColorId>(calendar?.color ?? COLOR_IDS.find((c) => !calendars.some((x) => x.color === c)) ?? 'graphite')
  const [asking, setAsking] = useState(false)
  const own = calendars.filter((c) => c.id !== TASKS_ID)
  const tasks = calendar?.id === TASKS_ID
  const inside = calendar ? events.filter((e) => e.deletedAt === null && e.calendarId === calendar.id).length : 0
  const ctx = () => useEventsStore.getState().ctx()

  const save = () => {
    if (!name.trim()) return
    if (calendar) saveCalendar(ctx(), calendar.id, tasks ? { color } : { name, color })
    else saveCalendar(ctx(), newCalendarId(ctx()), { name, color, order: Math.max(0, ...own.map((c) => c.order)) + 1, hidden: false, removed: false })
    onClose()
  }
  const onExport = async () => {
    // Also those whose own calendar is gone and that show in this one.
    const list = events.filter((e) => calendarOf(calendars, e.calendarId).id === calendar!.id)
    const file = `${name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'calendar'}.ics`
    try {
      if (await saveFile(new TextEncoder().encode(toIcs(list, name)), file, 'text/calendar', name)) showToast(`${file} saved.`)
    } catch (err) {
      console.error('Calendar export failed', err)
      showToast('The file could not be saved.')
    }
  }

  return (
    <Dialog label={calendar ? `Calendar: ${calendar.name}` : 'New calendar'} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save() }}>
        {!tasks && <input data-autofocus="" aria-label="Calendar name" placeholder="Name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} className={`${field} w-full`} />}
        <ColorPicker value={color} onChange={(c) => c && setColor(c)} />
        {asking ? (
          <div role="alert" className="flex flex-wrap items-center justify-end gap-2 text-sm">
            <span className="mr-auto">Delete {calendar!.name}?{inside > 0 && ` ${inside} event${inside === 1 ? '' : 's'} will go to Trash.`}</span>
            <button type="button" autoFocus onClick={() => setAsking(false)} className={btn}>Cancel</button>
            <button type="button" onClick={() => { deleteCalendar(calendar!.id, calendar!.name); onClose() }} className={`${btn} text-red-700 dark:text-red-400`}>Delete calendar</button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {calendar && !tasks && own.length > 1 && <button type="button" onClick={() => setAsking(true)} className={`${btn} text-red-700 dark:text-red-400`}>Delete</button>}
            {calendar && !tasks && <button type="button" onClick={() => void onExport()} className={btn}>Export .ics</button>}
            <span className="flex-1" />
            <button type="button" onClick={onClose} className={btn}>Cancel</button>
            <button type="submit" disabled={!name.trim()} className={main}>Save</button>
          </div>
        )}
      </form>
    </Dialog>
  )
}

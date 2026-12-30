import { strFromU8, unzipSync } from 'fflate'
import { useId, useState } from 'react'
import { TASKS_ID } from './calendars'
import { COLOR_IDS } from './colors'
import { commitWrites } from './commit'
import { btn, Dialog, field, main } from './Dialog'
import { newCalendarId, saveCalendar } from './eventsRepo'
import { useEventsStore } from './eventsStore'
import { importWrites, parseIcs, type IcsFile } from './ics'

const MAX_BYTES = 30_000_000
const OWN = 'own'
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** The calendar files in what was chosen: .ics as they are, or inside the .zip Google Calendar exports. */
export async function readCalendarFiles(files: File[]): Promise<{ name: string; file: IcsFile }[]> {
  const texts: { name: string; text: string }[] = []
  for (const f of files) {
    if (f.size > MAX_BYTES) throw new Error('too large')
    const bytes = new Uint8Array(await f.arrayBuffer())
    if (/\.zip$/i.test(f.name)) {
      let room = MAX_BYTES
      const inside = unzipSync(bytes, { filter: (z) => /\.ics$/i.test(z.name) && (room -= z.originalSize) >= 0 })
      if (room < 0) throw new Error('too large')
      for (const [name, data] of Object.entries(inside)) texts.push({ name, text: strFromU8(data) })
    } else texts.push({ name: f.name, text: new TextDecoder().decode(bytes) })
  }
  return texts.flatMap(({ name, text }) => {
    const file = parseIcs(text)
    return file ? [{ name: file.name ?? name.replace(/^.*[\\/]/, '').replace(/\.ics$/i, ''), file }] : []
  })
}

export function IcsDialog({ onClose }: { onClose(): void }) {
  const id = useId()
  const calendars = useEventsStore((s) => s.calendars)
  const [found, setFound] = useState<{ name: string; file: IcsFile }[] | null>(null)
  const [target, setTarget] = useState(OWN)
  const [error, setError] = useState<string | null>(null)
  const count = found?.reduce((n, f) => n + f.file.events.length, 0) ?? 0
  const simplified = found?.reduce((n, f) => n + f.file.simplified, 0) ?? 0
  const skipped = found?.reduce((n, f) => n + f.file.skipped, 0) ?? 0

  const choose = async (files: File[]) => {
    setError(null)
    setFound(null)
    if (files.length === 0) return
    try {
      const list = await readCalendarFiles(files)
      if (list.length === 0) setError('There is no calendar in this file. Choose an .ics file, or the .zip Google Calendar exports.')
      else setFound(list)
    } catch (err) {
      console.error('Reading a calendar file failed', err)
      setError('This file could not be read.')
    }
  }
  const add = () => {
    const { events, ctx } = useEventsStore.getState()
    const known = new Set(events.filter((e) => !e.undoTrashed).map((e) => e.id))
    let order = Math.max(0, ...calendars.map((c) => c.order))
    const writes = found!.flatMap(({ name, file }) => {
      if (target !== OWN) return importWrites(file.events, target, known)
      const existing = calendars.find((c) => c.id !== TASKS_ID && c.name === name)
      const list = importWrites(file.events, existing?.id ?? newCalendarId(ctx()), known)
      if (!existing && list.length > 0) {
        order++
        saveCalendar(ctx(), list[0].set!.calendarId!, { name, color: COLOR_IDS[order % COLOR_IDS.length], order, hidden: false, removed: false })
      }
      return list
    })
    const added = writes.filter((w) => w.set).length
    const here = count - added
    const said = [`Added ${plural(added, 'event')}.`, here > 0 ? `${here} ${here === 1 ? 'was' : 'were'} already here or in Trash.` : ''].filter(Boolean).join(' ')
    commitWrites(writes, said)
    onClose()
  }

  return (
    <Dialog label="Import a calendar" onClose={onClose}>
      <div className="space-y-3 text-sm">
        <p className="text-neutral-600 dark:text-neutral-400">An .ics file from Outlook, Apple Calendar or a school site, or the .zip from Google Calendar (Settings, Import and export).</p>
        <input data-autofocus="" type="file" aria-label="Calendar file" accept=".ics,.zip,text/calendar,application/zip" multiple onChange={(e) => void choose([...(e.target.files ?? [])])} className="block w-full" />
        {error && <p role="alert" className="text-red-600 dark:text-red-400">{error}</p>}
        {found && (
          <>
            <p role="status">
              {plural(count, 'event')} in {found.map((f) => f.name).join(', ')}.
              {simplified > 0 && ` ${plural(simplified, 'event')} repeat${simplified === 1 ? 's' : ''} in a way LockIN cannot show and will be added once.`}
              {skipped > 0 && ` ${plural(skipped, 'event')} without a date ${skipped === 1 ? 'is' : 'are'} left out.`}
            </p>
            <div className="flex items-center gap-2">
              <label htmlFor={`${id}-to`}>Add to</label>
              <select id={`${id}-to`} value={target} onChange={(e) => setTarget(e.target.value)} className={field}>
                <option value={OWN}>{found.length === 1 ? `A calendar named ${found[0].name}` : 'A calendar for each file'}</option>
                {calendars.filter((c) => c.id !== TASKS_ID).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
          </>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className={btn}>Cancel</button>
          <button type="button" disabled={count === 0} onClick={add} className={main}>Import</button>
        </div>
      </div>
    </Dialog>
  )
}

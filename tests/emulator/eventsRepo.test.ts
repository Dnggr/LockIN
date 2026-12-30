// @vitest-environment node
import { collection, doc, getDoc, getDocsFromServer, setDoc } from 'firebase/firestore'
import { afterEach, expect, it } from 'vitest'
import { newEvent, newEventId, restoreEvents, saveCalendar, toCalendar, toEvent, writeEvents } from '../../src/calendar/eventsRepo'
import type { CalEvent } from '../../src/calendar/eventModel'
import { deleteForever } from '../../src/trash/purgeRepo'
import { listenLocal } from '../../src/sync/collectionSync'
import { calEvent } from '../unit/calEvent'
import { closeAllDevices, openDevice, uniqueEmail, waitFor } from './helpers'

afterEach(closeAllDevices)
const { id: _i, updatedAt: _u, skips: _s, seriesId: _r, seriesDay: _d, deletedAt: _x, ...FIELDS } = calEvent()
type Dev = Awaited<ReturnType<typeof openDevice>>
const read = async (d: Dev) => (await getDocsFromServer(collection(d.db, 'users', d.uid, 'events'))).docs.map(toEvent)

it('an event made on A is on B; skips from both devices stay', { timeout: 20000 }, async () => {
  const email = uniqueEmail('ev')
  const a = await openDevice(email, true)
  const id = newEventId(a.ctx)
  writeEvents(a.ctx, [{ id, set: newEvent({ ...FIELDS, title: '  Class ', rrule: 'FREQ=DAILY' }) }])
  await a.flush()
  const b = await openDevice(email, false)
  expect(await read(b)).toMatchObject([{ id, title: 'Class', time: '09:00', skips: {}, deletedAt: null }])
  writeEvents(a.ctx, [{ id, skip: { '2026-12-17': true } }])
  writeEvents(b.ctx, [{ id, skip: { '2026-12-18': true } }])
  await a.flush(); await b.flush()
  expect((await read(a))[0]!.skips).toEqual({ '2026-12-17': true, '2026-12-18': true })
  // Moved: the whole map is replaced, and one day can be taken back.
  writeEvents(a.ctx, [{ id, set: { skips: { '2026-12-19': true, '2026-12-20': true } } }, { id, skip: { '2026-12-20': false } }])
  await a.flush()
  expect((await read(b))[0]!.skips).toEqual({ '2026-12-19': true })
})

it('a damaged event is not shown, and does not hide the others', async () => {
  const d = await openDevice(uniqueEmail('evbad'), true)
  await setDoc(doc(d.db, 'users', d.uid, 'events', 'bad'), { title: 'x', date: '2026-02-31' })
  await setDoc(doc(d.db, 'users', d.uid, 'events', 'odd'), { date: '2026-02-01', time: '25:00', minutes: -5, color: 'pink', reminders: ['x', 10] })
  const list = (await read(d)).filter((e): e is CalEvent => e !== null)
  expect(list).toMatchObject([{ id: 'odd', time: null, minutes: 60, color: null, reminders: [10] }])
})

it('trash, restore, delete forever leaves a tombstone that is not shown', { timeout: 20000 }, async () => {
  const d = await openDevice(uniqueEmail('evdel'), true)
  const id = newEventId(d.ctx)
  writeEvents(d.ctx, [{ id, set: newEvent(FIELDS) }])
  await d.flush()
  await deleteForever(d.ctx, 'events', id)
  expect((await read(d))[0]!.deletedAt).toBeNull()
  writeEvents(d.ctx, [{ id, set: { deletedAt: 5, undoTrashed: true } }])
  restoreEvents(d.ctx, [id])
  writeEvents(d.ctx, [{ id, set: { deletedAt: 5 } }])
  await d.flush()
  expect((await read(d))[0]).toMatchObject({ deletedAt: 5 })
  expect((await read(d))[0]).not.toHaveProperty('undoTrashed')
  await deleteForever(d.ctx, 'events', id)
  expect((await getDoc(doc(d.db, 'users', d.uid, 'events', id))).data()).toHaveProperty('purgedAt')
  let shown: unknown[] | null = null
  const stop = listenLocal(d.ctx, 'events', toEvent, (items) => { shown = items })
  await waitFor(() => shown !== null)
  expect(shown).toEqual([])
  // Imported again: it is there again.
  writeEvents(d.ctx, [{ id, set: newEvent(FIELDS), whole: true }])
  await d.flush()
  await waitFor(() => shown?.length === 1)
  stop()
})

it('a built-in calendar gets a document with only what changed', async () => {
  const d = await openDevice(uniqueEmail('cal'), true)
  saveCalendar(d.ctx, 'school', { hidden: true })
  await d.flush()
  const docs = await getDocsFromServer(collection(d.db, 'users', d.uid, 'calendars'))
  expect(docs.docs.map(toCalendar)).toEqual([{ id: 'school', hidden: true }])
})

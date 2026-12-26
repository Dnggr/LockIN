// @vitest-environment node
import { collection, doc, getDoc, getDocs, setDoc, writeBatch } from 'firebase/firestore'
import { strFromU8, unzipSync } from 'fflate'
import { afterAll, beforeEach, expect, it, vi } from 'vitest'

const net = vi.hoisted(() => ({ online: true }))
vi.mock('../../src/sync/index', () => ({ isOnline: () => net.online, syncTracker: { run: vi.fn() } }))

import { buildExport } from '../../src/account/exportData'
import { parseBackup, readImport } from '../../src/account/readImport'
import { restoreBackup } from '../../src/account/restoreBackup'
import { saveVersion, listVersions } from '../../src/notes/versionsRepo'
import { recordSession } from '../../src/focus/focusRepo'
import { createGoal } from '../../src/motivation/goalsRepo'
import { createQuote } from '../../src/motivation/quotesRepo'
import { createTask } from '../../src/tasks/tasksRepo'
import { createTemplate } from '../../src/templates/templatesRepo'
import { startCollectionSync } from '../../src/sync/collectionSync'
import { closeAllDevices, memoryStorage, openDevice, uniqueEmail, waitFor, type Device } from './helpers'

afterAll(closeAllDevices)
beforeEach(() => { net.online = true })

const at = (d: Device, ...p: string[]) => doc(d.db, 'users', d.uid, ...(p as [string, ...string[]]))
const base = { updatedAt: 1, deletedAt: null }
const text = (t: string) => JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] })
const link = (id: string) => JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'noteLink', attrs: { pageId: id } }] }] })
const dataOf = (zip: Uint8Array) => JSON.parse(strFromU8(unzipSync(zip)['data.json'])) as Record<string, Record<string, unknown>[]>
const file = (zip: Uint8Array) => new File([zip as BlobPart], 'lockin-export.zip')
const backupOf = (o: object) => parseBackup(JSON.stringify({ pages: [], tasks: [], ...o }))!.data

/** More levels than the server accepts (20). */
const deep = (n: number): object => (n === 0 ? {} : { a: deep(n - 1) })

async function fill(d: Device) {
  await setDoc(at(d, 'pages', 'root'), { ...base, title: 'Root', content: link('kid'), parentId: null, order: 1, pinned: true })
  await setDoc(at(d, 'pages', 'kid'), { ...base, title: 'Kid', content: text('hello'), parentId: 'root', order: 2 })
  await setDoc(at(d, 'pages', 'old'), { ...base, title: 'Old', content: '', parentId: null, order: 3, deletedAt: 5 })
  await setDoc(at(d, 'tasks', 't1'), { ...base, title: 'Rent', status: 'open', subtasks: { a: { title: 'Ask', done: true, order: 1 } }, repeat: 'monthly', deadline: '2027-02-28', monthDays: { deadline: { day: 31, on: '2027-02-28' } } })
  await setDoc(at(d, 'habits', 'h1'), { ...base, name: 'Read', days: [1, 2], checkins: { '2026-12-16': true } })
  await setDoc(at(d, 'health', '2026-12-16'), { ...base, date: '2026-12-16', water: 3 })
  await setDoc(at(d, 'hoursLogs', 'l1'), { ...base, name: 'OJT', targetHours: 10 })
  await setDoc(at(d, 'hoursEntries', 'e1'), { ...base, logId: 'l1', date: '2026-12-16' })
  await setDoc(at(d, 'settings', 'prefs'), { weekStart: 0 })
  const task = createTask(d.ctx, { title: 'Call', reminderAt: 1_800_000_000_000, pageId: 'kid' })
  createGoal(d.ctx, { name: 'Run', target: 10, unit: 'km' })
  createQuote(d.ctx, { text: 'Go', author: 'Me' })
  createTemplate(d.ctx, { name: 'Plan', content: text('plan') })
  await d.flush()
  recordSession(d.ctx, { taskId: task, startedAt: 1, endedAt: 1_500_001, minutes: 25 })
  saveVersion(d.ctx, 'kid', text('first'), 'Laptop')
  await d.flush()
  await new Promise((r) => setTimeout(r, 20))
  saveVersion(d.ctx, 'kid', text('second'), 'Phone')
  await d.flush()
}

it('export, then import into an empty account, gives the same account back; a second run adds nothing', { timeout: 30000 }, async () => {
  const a = await openDevice(uniqueEmail('imp-a'), true)
  await fill(a)
  const zip = await buildExport(a.ctx)
  const found = await readImport([file(zip)])
  if (found.kind !== 'backup') throw new Error('not a backup')
  expect(found.counts).toEqual({ notes: 2, tasks: 2, other: 9 })

  const b = await openDevice(uniqueEmail('imp-b'), true)
  const progress: number[] = []
  expect(await restoreBackup(b.ctx, found.data, (n) => progress.push(n))).toEqual({ added: found.counts, existing: 0, inTrash: 0, failed: 0 })
  expect(progress[0]).toBe(0)
  expect(progress.at(-1)).toBe(13)

  const clean = (all: Record<string, Record<string, unknown>[]>) =>
    Object.fromEntries(Object.entries(all).map(([k, l]) => [k, l.filter((i) => typeof i.deletedAt !== 'number').map(({ syncedAt: _s, ...i }) => i)]))
  const again = await buildExport(b.ctx)
  expect(clean(dataOf(again))).toEqual(clean(dataOf(zip)))
  expect((await listVersions(b.ctx, 'kid')).map((v) => v.deviceName)).toEqual(['Phone', 'Laptop'])

  expect(await restoreBackup(b.ctx, found.data)).toEqual({ added: { notes: 0, tasks: 0, other: 0 }, existing: 13, inTrash: 0, failed: 0 })
})

it('never touches what is there: newer text and trashed items stay, permanently deleted ones come back on every device', { timeout: 30000 }, async () => {
  const email = uniqueEmail('imp-keep')
  const d = await openDevice(email, true)
  await fill(d)
  const found = await readImport([file(await buildExport(d.ctx))])
  if (found.kind !== 'backup') throw new Error('not a backup')
  await setDoc(at(d, 'pages', 'root'), { title: 'Newer' }, { merge: true })
  await setDoc(at(d, 'pages', 'kid'), { deletedAt: 7 }, { merge: true })
  await setDoc(at(d, 'tasks', 't1'), { deletedAt: 7 }, { merge: true })
  await setDoc(at(d, 'tasks', 't1'), { purgedAt: 9, updatedAt: 9 })

  const other = await openDevice(email, false)
  let seen: string[] = []
  const stop = startCollectionSync<string>({
    ctx: other.ctx, uid: other.uid, collection: 'tasks', toModel: (s) => String(s.get('title')), onItems: (i) => { seen = i },
    onServerSynced: () => {}, isOnline: () => true, notifyPending: () => {}, storage: memoryStorage(),
  })
  const r = await restoreBackup(d.ctx, found.data)
  expect(r).toEqual({ added: { notes: 0, tasks: 1, other: 0 }, existing: 12, inTrash: 1, failed: 0 })
  expect((await getDoc(at(d, 'pages', 'root'))).get('title')).toBe('Newer')
  expect((await getDoc(at(d, 'pages', 'kid'))).get('deletedAt')).toBe(7)
  expect((await getDoc(at(d, 'tasks', 't1'))).data()).toMatchObject({ title: 'Rent', deletedAt: null })
  await waitFor(() => seen.includes('Rent'), 5000, 'second device sees the restored task')
  stop()
})

it('one damaged item does not stop the rest', { timeout: 30000 }, async () => {
  const d = await openDevice(uniqueEmail('imp-bad'), true)
  const r = await restoreBackup(d.ctx, backupOf({
    pages: [
      { id: 'ok', title: 'ok', content: '', versions: [{ id: 'v1', content: 'x', savedAt: 'soon', syncedAt: 'never' }, { id: 3 }, null, { id: '__v__', content: 'x' }, { id: '..', content: 'x' }, { id: 'a/b', content: 'x' }, { id: 'v2', content: 'y', savedAt: 1e300 }] },
      { id: 'nested', title: [[1], [2]] },
      { id: 'badfield', __bad__: 1 },
      { id: 'huge', content: 'x'.repeat(1_100_000) },
      { id: 'long', content: 'x'.repeat(500_001) },
      { id: 'noversions', title: 'n', versions: 'oops' },
    ],
    tasks: [{ id: 't', title: 't' }],
  }))
  expect(r).toEqual({ added: { notes: 3, tasks: 1, other: 0 }, existing: 0, inTrash: 0, failed: 3 })
  expect((await getDocs(collection(d.db, 'users', d.uid, 'pages', 'ok', 'versions'))).size).toBe(2)
})

it('an item the server refuses is counted, and the rest of its commit still goes in', { timeout: 30000 }, async () => {
  const d = await openDevice(uniqueEmail('imp-refused'), true)
  const data = backupOf({ tasks: [{ id: 't1', title: 'a' }, { id: 't2', title: 'b' }] })
  data.goals = [{ id: 'g', name: 'g' }]
  const nested = { id: 'nested', title: 'deep', deep: deep(25) }
  data.tasks.push(nested)
  // Only the server says no, so this goes through the item by item retry.
  expect(() => writeBatch(d.db).set(at(d, 'tasks', 'nested'), nested)).not.toThrow()
  const r = await restoreBackup(d.ctx, data)
  expect(r).toEqual({ added: { notes: 0, tasks: 2, other: 1 }, existing: 0, inTrash: 0, failed: 1 })
})

it('restores more than one commit can hold', { timeout: 60000 }, async () => {
  const d = await openDevice(uniqueEmail('imp-many'), true)
  const big = text('x'.repeat(400_000))
  const steps: number[] = []
  const r = await restoreBackup(d.ctx, backupOf({
    pages: Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, title: `p${i}`, content: big })),
    tasks: Array.from({ length: 900 }, (_, i) => ({ id: `t${i}`, title: `t${i}` })),
  }), (n) => steps.push(n))
  expect(r.added).toEqual({ notes: 20, tasks: 900, other: 0 })
  expect(steps.length).toBeGreaterThan(4)
  expect((await getDocs(collection(d.db, 'users', d.uid, 'tasks'))).size).toBe(900)
})

it('offline: refuses instead of guessing what is missing', async () => {
  const d = await openDevice(uniqueEmail('imp-off'), true)
  net.online = false
  await expect(restoreBackup(d.ctx, backupOf({ tasks: [{ id: 't' }] }))).rejects.toMatchObject({ code: 'offline' })
})

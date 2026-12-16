// @vitest-environment node
import { doc, setDoc } from 'firebase/firestore'
import { strFromU8, unzipSync } from 'fflate'
import { afterAll, expect, it } from 'vitest'
import { buildExport } from '../../src/account/exportData'
import { closeAllDevices, openDevice, uniqueEmail } from './helpers'

afterAll(async () => {
  await closeAllDevices()
})

const content = JSON.stringify({ type: 'doc', content: [{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Hi' }] }] })

it('exports every collection, versions, and live notes as Markdown; skips tombstones', { timeout: 30000 }, async () => {
  const d = await openDevice(uniqueEmail('export'), true)
  const at = (...p: string[]) => doc(d.db, 'users', d.uid, ...(p as [string, ...string[]]))
  const base = { updatedAt: 1, deletedAt: null }
  await setDoc(at('pages', 'root'), { ...base, title: 'Root', content, parentId: null, order: 1 })
  await setDoc(at('pages', 'kid'), { ...base, title: 'Kid', content, parentId: 'root', order: 1 })
  await setDoc(at('pages', 'trashed'), { ...base, title: 'Trashed', content, parentId: null, order: 2, deletedAt: 5 })
  await setDoc(at('pages', 'gone'), { purgedAt: 9, updatedAt: 9 })
  await setDoc(at('pages', 'root', 'versions', 'v1'), { content, savedAt: 3, deviceName: 'Laptop' })
  await setDoc(at('tasks', 't1'), { ...base, title: 'A task' })
  await setDoc(at('health', '2026-12-16'), { water: 3 })
  await setDoc(at('settings', 'prefs'), { weekStart: 1 })

  const files = unzipSync(await buildExport(d.ctx))
  expect(Object.keys(files).sort()).toEqual(['data.json', 'notes/Root.md', 'notes/Root/Kid.md'])
  expect(strFromU8(files['notes/Root.md'])).toBe('# Hi\n')
  const data = JSON.parse(strFromU8(files['data.json']))
  expect(data.pages.map((p: { id: string }) => p.id).sort()).toEqual(['kid', 'root', 'trashed'])
  const root = data.pages.find((p: { id: string }) => p.id === 'root')
  expect(root.versions).toHaveLength(1)
  expect(root.versions[0].deviceName).toBe('Laptop')
  expect(data.tasks[0].title).toBe('A task')
  expect(data.health[0].water).toBe(3)
  expect(data.settings[0].weekStart).toBe(1)
  for (const k of ['focusSessions', 'habits', 'goals', 'quotes', 'templates', 'hoursLogs', 'hoursEntries']) expect(data[k]).toEqual([])
})

it('survives a malformed page, shows linked tasks\' done state, and skips entries of a purged log', { timeout: 30000 }, async () => {
  const d = await openDevice(uniqueEmail('export2'), true)
  const at = (...p: string[]) => doc(d.db, 'users', d.uid, ...(p as [string, ...string[]]))
  const linked = JSON.stringify({ type: 'doc', content: [{ type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false, taskId: 't1' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Call' }] }] }] }] })
  await setDoc(at('pages', 'bad'), { title: 42, content: linked, parentId: 7, order: 'x', updatedAt: 1, deletedAt: null })
  await setDoc(at('tasks', 't1'), { title: 'Call', status: 'done', updatedAt: 1, deletedAt: null })
  await setDoc(at('hoursLogs', 'l1'), { name: 'OJT', targetHours: 10, createdAt: 1, deletedAt: null })
  await setDoc(at('hoursLogs', 'l2'), { purgedAt: 9, updatedAt: 9 })
  await setDoc(at('hoursEntries', 'e1'), { logId: 'l1', date: '2026-12-16' })
  await setDoc(at('hoursEntries', 'e2'), { logId: 'l2', date: '2026-12-16' })
  await setDoc(at('hoursEntries', 'e3'), { logId: 'never-existed', date: '2026-12-16' })

  const files = unzipSync(await buildExport(d.ctx))
  expect(strFromU8(files['notes/Untitled.md'])).toBe('- [x] Call\n')
  const data = JSON.parse(strFromU8(files['data.json']))
  expect(data.hoursEntries.map((e: { id: string }) => e.id)).toEqual(['e1'])
})

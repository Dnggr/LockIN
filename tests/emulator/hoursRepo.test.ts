// @vitest-environment node
import { doc, getDocFromServer } from 'firebase/firestore'
import { afterEach, describe, expect, it } from 'vitest'
import { addEntry, createLog, trashEntry, trashLog, updateEntry, updateLog } from '../../src/templates/hoursRepo'
import { closeAllDevices, openDevice, uniqueEmail } from './helpers'

afterEach(async () => {
  await closeAllDevices()
})

type Dev = Awaited<ReturnType<typeof openDevice>>
const ref = (d: Dev, col: string, id: string) => doc(d.db, 'users', d.uid, col, id)

describe('hoursRepo', () => {
  it('creates, updates and trashes a log', { timeout: 20000 }, async () => {
    const d = await openDevice(uniqueEmail('hlog'), true)
    const id = createLog(d.ctx, { name: ' OJT ', targetHours: 486 })
    await d.flush()
    let data = (await getDocFromServer(ref(d, 'hoursLogs', id))).data()!
    expect(data).toMatchObject({ name: 'OJT', targetHours: 486, deletedAt: null })
    expect(typeof data.createdAt).toBe('number')
    expect(data.syncedAt).toBeDefined()
    updateLog(d.ctx, id, { targetHours: 300, name: 'Intern' })
    await d.flush()
    data = (await getDocFromServer(ref(d, 'hoursLogs', id))).data()!
    expect(data).toMatchObject({ name: 'Intern', targetHours: 300 })
    trashLog(d.ctx, id)
    await d.flush()
    expect(typeof (await getDocFromServer(ref(d, 'hoursLogs', id))).data()!.deletedAt).toBe('number')
  })

  it('adds, updates and trashes an entry', { timeout: 20000 }, async () => {
    const d = await openDevice(uniqueEmail('hent'), true)
    const id = addEntry(d.ctx, { logId: 'L', date: '2026-12-14', timeIn: '08:00', timeOut: '17:00', breakMin: 60, work: 'Filing' })
    await d.flush()
    let data = (await getDocFromServer(ref(d, 'hoursEntries', id))).data()!
    expect(data).toMatchObject({ logId: 'L', date: '2026-12-14', timeIn: '08:00', timeOut: '17:00', breakMin: 60, work: 'Filing', deletedAt: null })
    expect(data.syncedAt).toBeDefined()
    updateEntry(d.ctx, id, { timeOut: '18:00', work: 'Filing and calls' })
    await d.flush()
    data = (await getDocFromServer(ref(d, 'hoursEntries', id))).data()!
    expect(data).toMatchObject({ timeIn: '08:00', timeOut: '18:00', work: 'Filing and calls', logId: 'L' })
    trashEntry(d.ctx, id)
    await d.flush()
    expect(typeof (await getDocFromServer(ref(d, 'hoursEntries', id))).data()!.deletedAt).toBe('number')
  })
})

// @vitest-environment node
import { collection, disableNetwork, doc, enableNetwork, getDocsFromServer, getDocFromServer, waitForPendingWrites } from 'firebase/firestore'
import { afterEach, describe, expect, it } from 'vitest'
import { addExercise, addWater, removeExercise, setMood, setSleep, toHealthDay } from '../../src/health/healthRepo'
import { closeAllDevices, openDevice, uniqueEmail } from './helpers'

afterEach(async () => {
  await closeAllDevices()
})

type Dev = Awaited<ReturnType<typeof openDevice>>
const ref = (d: Dev, date: string) => doc(d.db, 'users', d.uid, 'health', date)
const DAY = '2026-12-15'

describe('healthRepo', () => {
  it('first addWater creates the doc with date and deletedAt null', { timeout: 20000 }, async () => {
    const d = await openDevice(uniqueEmail('hwater'), true)
    addWater(d.ctx, DAY, 1)
    await d.flush()
    const data = (await getDocFromServer(ref(d, DAY))).data()!
    expect(data).toMatchObject({ date: DAY, water: 1, deletedAt: null })
    expect(typeof data.updatedAt).toBe('number')
    expect(data.syncedAt).toBeDefined()
    addWater(d.ctx, DAY, -1)
    await d.flush()
    expect((await getDocFromServer(ref(d, DAY))).data()!.water).toBe(0)
  })

  it('two devices add water offline, then both reconnect: total includes both', { timeout: 30000 }, async () => {
    const email = uniqueEmail('h2dev')
    const a = await openDevice(email, true)
    addWater(a.ctx, DAY, 1)
    await a.flush()
    const b = await openDevice(email, false)
    await getDocsFromServer(collection(b.db, 'users', b.uid, 'health'))
    await disableNetwork(a.db)
    await disableNetwork(b.db)
    addWater(a.ctx, DAY, 1)
    addWater(a.ctx, DAY, 1)
    addWater(b.ctx, DAY, 1)
    await enableNetwork(a.db)
    await enableNetwork(b.db)
    await waitForPendingWrites(a.db)
    await waitForPendingWrites(b.db)
    await a.flush()
    await b.flush()
    expect((await getDocFromServer(ref(b, DAY))).data()!.water).toBe(4)
  })

  it('exercise entries from two devices both stay; remove only removes its own', { timeout: 30000 }, async () => {
    const email = uniqueEmail('hex')
    const a = await openDevice(email, true)
    const b = await openDevice(email, false)
    addWater(a.ctx, DAY, 1)
    await a.flush()
    await getDocsFromServer(collection(b.db, 'users', b.uid, 'health'))
    await disableNetwork(a.db)
    await disableNetwork(b.db)
    const idA = addExercise(a.ctx, DAY, 'Run', 30)
    const idB = addExercise(b.ctx, DAY, 'Walk', 20)
    await enableNetwork(a.db)
    await enableNetwork(b.db)
    await waitForPendingWrites(a.db)
    await waitForPendingWrites(b.db)
    await a.flush()
    await b.flush()
    expect(idA).not.toBe(idB)
    let day = toHealthDay(await getDocFromServer(ref(a, DAY)) as never)
    expect(day.exercise.map((e) => e.id).sort()).toEqual([idA, idB].sort())
    expect(day.exercise.find((e) => e.id === idA)).toMatchObject({ type: 'Run', minutes: 30 })
    removeExercise(a.ctx, DAY, idA)
    await a.flush()
    day = toHealthDay(await getDocFromServer(ref(a, DAY)) as never)
    expect(day.exercise.map((e) => e.id)).toEqual([idB])
    expect(day.water).toBe(1)
  })

  it('mood set then cleared leaves null; sleep and note save', { timeout: 20000 }, async () => {
    const d = await openDevice(uniqueEmail('hmood'), true)
    setMood(d.ctx, DAY, 4, 'tired')
    await d.flush()
    expect((await getDocFromServer(ref(d, DAY))).data()).toMatchObject({ mood: 4, moodNote: 'tired' })
    setMood(d.ctx, DAY, null)
    await d.flush()
    expect((await getDocFromServer(ref(d, DAY))).data()).toMatchObject({ mood: null, moodNote: 'tired' })
    setSleep(d.ctx, DAY, '23:30', '07:00')
    await d.flush()
    const day = toHealthDay(await getDocFromServer(ref(d, DAY)) as never)
    expect(day).toMatchObject({ sleepStart: '23:30', sleepEnd: '07:00', mood: null })
  })

  it('logging yesterday leaves today untouched', { timeout: 20000 }, async () => {
    const d = await openDevice(uniqueEmail('hyest'), true)
    addWater(d.ctx, '2026-12-14', 1)
    await d.flush()
    expect((await getDocsFromServer(collection(d.db, 'users', d.uid, 'health'))).docs.map((s) => s.id)).toEqual(['2026-12-14'])
  })
})

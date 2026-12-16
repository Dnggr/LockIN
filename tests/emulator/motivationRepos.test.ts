// @vitest-environment node
import { collection, disableNetwork, doc, enableNetwork, getDocFromServer, getDocsFromServer, waitForPendingWrites } from 'firebase/firestore'
import { afterEach, describe, expect, it } from 'vitest'
import { createGoal, addToGoal, updateGoal, trashGoal, restoreGoal } from '../../src/motivation/goalsRepo'
import { createHabit, restoreHabit, setCheckin, trashHabit, updateHabit } from '../../src/motivation/habitsRepo'
import { createQuote, restoreQuote, trashQuote } from '../../src/motivation/quotesRepo'
import { closeAllDevices, openDevice, uniqueEmail } from './helpers'

afterEach(async () => {
  await closeAllDevices()
})

type Dev = Awaited<ReturnType<typeof openDevice>>
const ref = (d: Dev, col: string, id: string) => doc(d.db, 'users', d.uid, col, id)

describe('habitsRepo', () => {
  it('creates with sorted days, updates, trashes and restores', { timeout: 20000 }, async () => {
    const d = await openDevice(uniqueEmail('hab'), true)
    const id = createHabit(d.ctx, { name: 'Read', days: [5, 1, 3, 1] })
    await d.flush()
    let data = (await getDocFromServer(ref(d, 'habits', id))).data()!
    expect(data).toMatchObject({ name: 'Read', days: [1, 3, 5], deletedAt: null })
    expect(typeof data.createdAt).toBe('number')
    expect(data.syncedAt).toBeDefined()
    updateHabit(d.ctx, id, { name: 'Read more', days: [2, 0] })
    await d.flush()
    data = (await getDocFromServer(ref(d, 'habits', id))).data()!
    expect(data).toMatchObject({ name: 'Read more', days: [0, 2] })
    trashHabit(d.ctx, id)
    await d.flush()
    expect(typeof (await getDocFromServer(ref(d, 'habits', id))).data()!.deletedAt).toBe('number')
    restoreHabit(d.ctx, id)
    await d.flush()
    expect((await getDocFromServer(ref(d, 'habits', id))).data()!.deletedAt).toBeNull()
  })

  it('check-ins from two offline devices both survive; uncheck removes only its date', { timeout: 30000 }, async () => {
    const email = uniqueEmail('hchk')
    const a = await openDevice(email, true)
    const id = createHabit(a.ctx, { name: 'Run', days: [1, 2] })
    await a.flush()
    const b = await openDevice(email, false)
    await getDocsFromServer(collection(b.db, 'users', b.uid, 'habits'))
    await disableNetwork(a.db)
    await disableNetwork(b.db)
    setCheckin(a.ctx, id, '2026-12-14', true)
    setCheckin(b.ctx, id, '2026-12-15', true)
    await enableNetwork(a.db)
    await enableNetwork(b.db)
    await waitForPendingWrites(a.db)
    await waitForPendingWrites(b.db)
    await a.flush()
    await b.flush()
    expect((await getDocFromServer(ref(b, 'habits', id))).data()!.checkins).toEqual({ '2026-12-14': true, '2026-12-15': true })
    setCheckin(a.ctx, id, '2026-12-14', false)
    await a.flush()
    expect((await getDocFromServer(ref(a, 'habits', id))).data()!.checkins).toEqual({ '2026-12-15': true })
  })
})

describe('goalsRepo', () => {
  it('two devices add offline: current grows by the sum', { timeout: 30000 }, async () => {
    const email = uniqueEmail('goal')
    const a = await openDevice(email, true)
    const id = createGoal(a.ctx, { name: 'Pages', target: 100, unit: 'pages' })
    await a.flush()
    expect((await getDocFromServer(ref(a, 'goals', id))).data()).toMatchObject({ name: 'Pages', target: 100, current: 0, unit: 'pages', deletedAt: null })
    const b = await openDevice(email, false)
    await getDocsFromServer(collection(b.db, 'users', b.uid, 'goals'))
    await disableNetwork(a.db)
    await disableNetwork(b.db)
    addToGoal(a.ctx, id, 2)
    addToGoal(b.ctx, id, 3)
    await enableNetwork(a.db)
    await enableNetwork(b.db)
    await waitForPendingWrites(a.db)
    await waitForPendingWrites(b.db)
    await a.flush()
    await b.flush()
    expect((await getDocFromServer(ref(b, 'goals', id))).data()!.current).toBe(5)
  })

  it('update sets current directly; trash and restore', { timeout: 20000 }, async () => {
    const d = await openDevice(uniqueEmail('goal2'), true)
    const id = createGoal(d.ctx, { name: 'Km', target: 10, unit: 'km' })
    addToGoal(d.ctx, id, 4)
    updateGoal(d.ctx, id, { current: 7, target: 20 })
    await d.flush()
    expect((await getDocFromServer(ref(d, 'goals', id))).data()).toMatchObject({ current: 7, target: 20, name: 'Km' })
    trashGoal(d.ctx, id)
    await d.flush()
    expect(typeof (await getDocFromServer(ref(d, 'goals', id))).data()!.deletedAt).toBe('number')
    restoreGoal(d.ctx, id)
    await d.flush()
    expect((await getDocFromServer(ref(d, 'goals', id))).data()!.deletedAt).toBeNull()
  })
})

describe('quotesRepo', () => {
  it('creates (trimmed and capped), trashes and restores', { timeout: 20000 }, async () => {
    const d = await openDevice(uniqueEmail('quote'), true)
    const id = createQuote(d.ctx, { text: '  Hello  ', author: ' Me ' })
    await d.flush()
    expect((await getDocFromServer(ref(d, 'quotes', id))).data()).toMatchObject({ text: 'Hello', author: 'Me', deletedAt: null })
    const long = createQuote(d.ctx, { text: 'x'.repeat(600), author: 'y'.repeat(150) })
    await d.flush()
    const data = (await getDocFromServer(ref(d, 'quotes', long))).data()!
    expect(data.text).toHaveLength(500)
    expect(data.author).toHaveLength(100)
    trashQuote(d.ctx, id)
    await d.flush()
    expect(typeof (await getDocFromServer(ref(d, 'quotes', id))).data()!.deletedAt).toBe('number')
    restoreQuote(d.ctx, id)
    await d.flush()
    expect((await getDocFromServer(ref(d, 'quotes', id))).data()!.deletedAt).toBeNull()
  })
})

// @vitest-environment node
import { disableNetwork, doc, enableNetwork, getDoc, getDocsFromServer, collection, waitForPendingWrites } from 'firebase/firestore'
import { afterEach, describe, expect, it } from 'vitest'
import { createTask, listenLocalTasks, patchSubtask, restoreTask, setTaskDone, trashTask, trashUndoneNext, updateTask } from '../../src/tasks/tasksRepo'
import { listenPrefs, setPrefsDoc } from '../../src/settings/prefsRepo'
import { subtaskList, type Task } from '../../src/tasks/taskModel'
import { addDays, todayStr } from '../../src/tasks/dates'
import { closeAllDevices, openDevice, uniqueEmail, waitFor } from './helpers'

const TODAY = todayStr()

afterEach(async () => {
  await closeAllDevices()
})

type Dev = Awaited<ReturnType<typeof openDevice>>
const taskRef = (d: Dev, id: string) => doc(d.db, 'users', d.uid, 'tasks', id)

function localTasks(d: Dev) {
  const state = { tasks: [] as Task[] }
  const unsub = listenLocalTasks(d.ctx, (tasks) => { state.tasks = tasks })
  return { state, unsub }
}

describe('tasksRepo', () => {
  it('create on A appears on B with defaults', { timeout: 20000 }, async () => {
    const email = uniqueEmail('tcreate')
    const a = await openDevice(email, true)
    const id = createTask(a.ctx, { title: 'Write report' })
    await a.flush()
    const b = await openDevice(email, false)
    await getDocsFromServer(collection(b.db, 'users', b.uid, 'tasks'))
    const l = localTasks(b)
    await waitFor(() => l.state.tasks.some((t) => t.id === id), 10000, 'task on B')
    expect(l.state.tasks.find((t) => t.id === id)).toMatchObject({
      title: 'Write report', notes: '', priority: 0, deadline: null, targetDate: null, estimateMin: null, limitMin: null,
      actualMin: null, status: 'open', reminderAt: null, repeat: 'none', pageId: null, seriesId: null, completedAt: null, deletedAt: null,
    })
    l.unsub()
  })

  it('updateTask writes only given fields and caps title', async () => {
    const d = await openDevice(uniqueEmail('tupd'), true)
    const id = createTask(d.ctx, { title: 'x', notes: 'keep', priority: 2 })
    updateTask(d.ctx, id, { title: 'y'.repeat(1500) })
    await d.flush()
    const data = (await getDoc(taskRef(d, id))).data()!
    expect(data.title).toHaveLength(1000)
    expect(data).toMatchObject({ notes: 'keep', priority: 2 })
  })

  it('setTaskDone on a weekly task creates exactly one next task; re-tick keeps an edited next task', { timeout: 20000 }, async () => {
    const d = await openDevice(uniqueEmail('trepeat'), true)
    const id = createTask(d.ctx, { title: 'Weekly', repeat: 'weekly', deadline: TODAY, targetDate: null, estimateMin: 25 })
    await d.flush()
    const l = localTasks(d)
    await waitFor(() => l.state.tasks.length === 1, 5000, 'task local')
    const ids = () => new Set(l.state.tasks.map((t) => t.id))
    setTaskDone(d.ctx, l.state.tasks[0], true, ids())
    await d.flush()
    const nextId = `${id}_${addDays(TODAY, 7)}`
    await waitFor(() => l.state.tasks.length === 2, 5000, 'next task local')
    const next = (await getDoc(taskRef(d, nextId))).data()!
    expect(next).toMatchObject({ status: 'open', deadline: addDays(TODAY, 7), seriesId: id, pageId: null, completedAt: null })
    expect((await getDoc(taskRef(d, id))).data()).toMatchObject({ status: 'done' })

    setTaskDone(d.ctx, l.state.tasks.find((t) => t.id === id)!, false, ids())
    updateTask(d.ctx, nextId, { title: 'Edited next' })
    await d.flush()
    await waitFor(() => l.state.tasks.find((t) => t.id === id)?.status === 'open' && l.state.tasks.find((t) => t.id === nextId)?.title === 'Edited next', 5000, 'untick+edit local')
    setTaskDone(d.ctx, l.state.tasks.find((t) => t.id === id)!, true, ids())
    await d.flush()
    const snap = await getDocsFromServer(collection(d.db, 'users', d.uid, 'tasks'))
    expect(snap.size).toBe(2)
    expect((await getDoc(taskRef(d, nextId))).get('title')).toBe('Edited next')
    expect((await getDoc(taskRef(d, id))).get('status')).toBe('done')
    l.unsub()
  })

  it('a monthly task keeps its day of month through a short month', { timeout: 20000 }, async () => {
    const d = await openDevice(uniqueEmail('tmonth'), true)
    const id = createTask(d.ctx, { title: 'Rent', repeat: 'monthly', deadline: '2027-01-31', estimateMin: 15 })
    await d.flush()
    const l = localTasks(d)
    const tick = async (taskId: string) => {
      await waitFor(() => l.state.tasks.some((t) => t.id === taskId), 5000, `${taskId} local`)
      setTaskDone(d.ctx, l.state.tasks.find((t) => t.id === taskId)!, true, new Set(l.state.tasks.map((t) => t.id)))
      await d.flush()
    }
    await tick(id)
    await tick(`${id}_2027-02-28`)
    expect((await getDoc(taskRef(d, `${id}_2027-03-31`))).data()).toMatchObject({ status: 'open', deadline: '2027-03-31' })
    l.unsub()
  })

  it('two devices completing the same task offline produce one next task', { timeout: 30000 }, async () => {
    const email = uniqueEmail('tdup')
    const a = await openDevice(email, true)
    const id = createTask(a.ctx, { title: 'Daily', repeat: 'daily', targetDate: TODAY, estimateMin: 15 })
    await a.flush()
    const b = await openDevice(email, false)
    const la = localTasks(a)
    const lb = localTasks(b)
    await getDocsFromServer(collection(b.db, 'users', b.uid, 'tasks'))
    await waitFor(() => la.state.tasks.length === 1 && lb.state.tasks.length === 1, 10000, 'both see task')
    await disableNetwork(a.db)
    await disableNetwork(b.db)
    setTaskDone(a.ctx, la.state.tasks[0], true, new Set(la.state.tasks.map((t) => t.id)))
    setTaskDone(b.ctx, lb.state.tasks[0], true, new Set(lb.state.tasks.map((t) => t.id)))
    await enableNetwork(a.db)
    await enableNetwork(b.db)
    await waitForPendingWrites(a.db)
    await waitForPendingWrites(b.db)
    await a.flush()
    await b.flush()
    const snap = await getDocsFromServer(collection(b.db, 'users', b.uid, 'tasks'))
    const nexts = snap.docs.filter((s) => s.id !== id)
    expect(nexts.map((s) => s.id)).toEqual([`${id}_${addDays(TODAY, 1)}`])
    la.unsub()
    lb.unsub()
  })

  it('tick, Undo, tick on a repeating task: one live next, nothing stray (marker persisted)', { timeout: 20000 }, async () => {
    const d = await openDevice(uniqueEmail('tundo'), true)
    const id = createTask(d.ctx, { title: 'Weekly', repeat: 'weekly', deadline: TODAY, targetDate: null, estimateMin: 25 })
    await d.flush()
    const l = localTasks(d)
    await waitFor(() => l.state.tasks.length === 1, 5000, 'task local')
    const ids = () => new Set(l.state.tasks.map((t) => t.id))
    setTaskDone(d.ctx, l.state.tasks[0], true, ids())
    await d.flush()
    const nextId = `${id}_${addDays(TODAY, 7)}`
    await waitFor(() => l.state.tasks.length === 2, 5000, 'next local')
    // Undo
    setTaskDone(d.ctx, l.state.tasks.find((t) => t.id === id)!, false, ids())
    trashUndoneNext(d.ctx, nextId)
    await d.flush()
    expect((await getDoc(taskRef(d, nextId))).data()).toMatchObject({ undoTrashed: true, deletedAt: expect.any(Number) })
    l.unsub()
    // Fresh listener: the marker comes back from the docs, no module state involved.
    const fresh = localTasks(d)
    await waitFor(() => fresh.state.tasks.length === 2, 5000, 'reload')
    const marked = fresh.state.tasks.find((t) => t.id === nextId)!
    expect(marked.undoTrashed).toBe(true)
    const known = new Set(fresh.state.tasks.filter((t) => !(t.undoTrashed && t.deletedAt !== null)).map((t) => t.id))
    setTaskDone(d.ctx, fresh.state.tasks.find((t) => t.id === id)!, true, known)
    await d.flush()
    const next = (await getDoc(taskRef(d, nextId))).data()!
    expect(next).toMatchObject({ status: 'open', deletedAt: null })
    expect(next).not.toHaveProperty('undoTrashed')
    expect((await getDocsFromServer(collection(d.db, 'users', d.uid, 'tasks'))).size).toBe(2)
    fresh.unsub()
  })

  it('a deliberate trash or restore drops an Undo marker', async () => {
    const d = await openDevice(uniqueEmail('tmark'), true)
    const id = createTask(d.ctx, { title: 'M' })
    trashUndoneNext(d.ctx, id)
    restoreTask(d.ctx, id)
    await d.flush()
    expect((await getDoc(taskRef(d, id))).data()).toMatchObject({ deletedAt: null, undoTrashed: false })
    trashTask(d.ctx, id)
    await d.flush()
    expect((await getDoc(taskRef(d, id))).get('undoTrashed')).toBe(false)
  })

  it('trash and restore round trip', async () => {
    const d = await openDevice(uniqueEmail('ttrash'), true)
    const id = createTask(d.ctx, { title: 'T' })
    trashTask(d.ctx, id)
    await d.flush()
    expect((await getDoc(taskRef(d, id))).get('deletedAt')).toEqual(expect.any(Number))
    restoreTask(d.ctx, id)
    await d.flush()
    expect((await getDoc(taskRef(d, id))).get('deletedAt')).toBeNull()
  })

  it('subtasks changed on two offline devices all stay', { timeout: 20000 }, async () => {
    const email = uniqueEmail('tsub')
    const a = await openDevice(email, true)
    const sub = (title: string, order: number) => ({ title, done: false, order })
    const id = createTask(a.ctx, { title: 'Trip', subtasks: { one: sub('Book', 1), two: sub('Pack', 2), gone: sub('Old', 3) } })
    await a.flush()
    const b = await openDevice(email, false)
    await getDocsFromServer(collection(b.db, 'users', b.uid, 'tasks'))
    await disableNetwork(a.db)
    await disableNetwork(b.db)
    patchSubtask(a.ctx, id, 'one', { done: true })
    patchSubtask(a.ctx, id, 'gone', null)
    patchSubtask(b.ctx, id, 'one', { title: 'Book a ferry' })
    patchSubtask(b.ctx, id, 'gone', { done: true })
    patchSubtask(b.ctx, id, 'three', sub('Eat', 4))
    await enableNetwork(a.db)
    await waitForPendingWrites(a.db)
    await enableNetwork(b.db)
    await waitForPendingWrites(b.db)
    await getDocsFromServer(collection(a.db, 'users', a.uid, 'tasks'))
    const l = localTasks(a)
    const want = JSON.stringify([['one', 'Book a ferry', true], ['two', 'Pack', false], ['three', 'Eat', false]])
    await waitFor(() => JSON.stringify(l.state.tasks.flatMap((t) => subtaskList(t).map((s) => [s.id, s.title, s.done]))) === want, 5000, 'merged subtasks')
    l.unsub()
  })

  it('local listener coerces bad fields', async () => {
    const d = await openDevice(uniqueEmail('tcoerce'), true)
    const { setDoc } = await import('firebase/firestore')
    await setDoc(taskRef(d, 'bad'), { title: 5, priority: 9, status: 'x', repeat: 'hourly', deadline: 12, targetDate: 'ok' })
    const l = localTasks(d)
    await waitFor(() => l.state.tasks.length === 1, 5000, 'bad task')
    expect(l.state.tasks[0]).toMatchObject({
      id: 'bad', title: '', priority: 0, status: 'open', repeat: 'none', deadline: null, targetDate: 'ok',
      estimateMin: null, notes: '', pageId: null, seriesId: null, deletedAt: null, updatedAt: 0,
    })
    l.unsub()
  })
})

describe('prefs', () => {
  it('defaults until set on A, then B sees it; invalid values coerce', { timeout: 20000 }, async () => {
    const email = uniqueEmail('prefs')
    const a = await openDevice(email, true)
    const b = await openDevice(email, false)
    let seenB: unknown = 'none'
    const unsub = listenPrefs(b.ctx, (p) => { seenB = p })
    await waitFor(() => seenB === null, 10000, 'B sees no doc')
    setPrefsDoc(a.ctx, { parkinsonPct: 50, weekStart: 0 })
    await a.flush()
    await waitFor(() => JSON.stringify(seenB) === JSON.stringify({ parkinsonPct: 50, weekStart: 0, waterGoal: 8, journalTemplate: 'blank' }), 10000, 'B sees prefs')
    setPrefsDoc(a.ctx, { parkinsonPct: 60 as 50 })
    await a.flush()
    await waitFor(() => JSON.stringify(seenB) === JSON.stringify({ parkinsonPct: 75, weekStart: 0, waterGoal: 8, journalTemplate: 'blank' }), 10000, 'coerced')
    unsub()
  })
})

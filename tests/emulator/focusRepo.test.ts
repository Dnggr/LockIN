// @vitest-environment node
import { collection, doc, getDoc, getDocs } from 'firebase/firestore'
import { afterEach, describe, expect, it } from 'vitest'
import { recordSession } from '../../src/focus/focusRepo'
import { createTask } from '../../src/tasks/tasksRepo'
import { closeAllDevices, openDevice, uniqueEmail } from './helpers'

afterEach(async () => {
  await closeAllDevices()
})

describe('focusRepo', () => {
  it('records a session doc and adds minutes to actualMin with increment', { timeout: 20000 }, async () => {
    const d = await openDevice(uniqueEmail('focus'), true)
    const id = createTask(d.ctx, { title: 'Timed' })
    await d.flush()
    const sessions = collection(d.db, 'users', d.uid, 'focusSessions')
    const actual = async () => (await getDoc(doc(d.db, 'users', d.uid, 'tasks', id))).data()!.actualMin
    expect(await actual()).toBeNull()

    recordSession(d.ctx, { taskId: id, startedAt: 1000, endedAt: 2000, minutes: 12 })
    await d.flush()
    const docs = (await getDocs(sessions)).docs
    expect(docs).toHaveLength(1)
    expect(docs[0].data()).toMatchObject({ taskId: id, startedAt: 1000, endedAt: 2000, minutes: 12, deletedAt: null })
    expect(typeof docs[0].data().updatedAt).toBe('number')
    expect(docs[0].data().syncedAt).toBeDefined()
    expect(await actual()).toBe(12)

    recordSession(d.ctx, { taskId: id, startedAt: 3000, endedAt: 4000, minutes: 8 })
    await d.flush()
    expect(await actual()).toBe(20)
    expect((await getDocs(sessions)).docs).toHaveLength(2)
  })

  it('a null-task session writes only the session; minutes under 1 write nothing', { timeout: 20000 }, async () => {
    const d = await openDevice(uniqueEmail('focus0'), true)
    recordSession(d.ctx, { taskId: null, startedAt: 1, endedAt: 2, minutes: 25 })
    recordSession(d.ctx, { taskId: null, startedAt: 1, endedAt: 2, minutes: 0 })
    await d.flush()
    const docs = (await getDocs(collection(d.db, 'users', d.uid, 'focusSessions'))).docs
    expect(docs).toHaveLength(1)
    expect(docs[0].data().taskId).toBeNull()
  })
})

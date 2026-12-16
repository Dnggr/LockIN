// @vitest-environment node
import { readFileSync } from 'node:fs'
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { deleteDoc, doc, getDoc, setDoc } from 'firebase/firestore'
import { afterAll, beforeAll, describe, it } from 'vitest'

let env: RulesTestEnvironment

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-lockin',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  })
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'users/alice/pages/p1/versions/v1'), { content: 'old' })
  })
})

afterAll(async () => {
  await env?.cleanup()
})

describe('firestore rules', () => {
  it('owner can read and write own pages', async () => {
    const alice = env.authenticatedContext('alice').firestore()
    await assertSucceeds(setDoc(doc(alice, 'users/alice/pages/p1'), { title: 'x' }))
    await assertSucceeds(getDoc(doc(alice, 'users/alice/pages/p1')))
  })

  it('second account cannot read first account data', async () => {
    const bob = env.authenticatedContext('bob').firestore()
    await assertFails(getDoc(doc(bob, 'users/alice/pages/p1')))
    await assertFails(getDoc(doc(bob, 'users/alice/pages/p1/versions/v1')))
  })

  it('signed-out user cannot read', async () => {
    const unauth = env.unauthenticatedContext().firestore()
    await assertFails(getDoc(doc(unauth, 'users/alice')))
  })
})

describe('tasks and prefs rules', () => {
  it('second account cannot read first account tasks or prefs', async () => {
    const alice = env.authenticatedContext('u1').firestore()
    await assertSucceeds(setDoc(doc(alice, 'users/u1/tasks/x'), { title: 't' }))
    await assertSucceeds(setDoc(doc(alice, 'users/u1/settings/prefs'), { parkinsonPct: 75 }))
    const u2 = env.authenticatedContext('u2').firestore()
    await assertFails(getDoc(doc(u2, 'users/u1/tasks/x')))
    await assertFails(getDoc(doc(u2, 'users/u1/settings/prefs')))
  })
})

describe('purge tombstone rules', () => {
  const tomb = { purgedAt: 1, updatedAt: 1 }
  it('allows a tombstone over a trashed doc, an existing tombstone and a missing doc', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'users/t1/pages/trashed'), { title: 'x', deletedAt: 5 })
      await setDoc(doc(ctx.firestore(), 'users/t1/pages/tomb'), { purgedAt: 1 })
    })
    const db = env.authenticatedContext('t1').firestore()
    await assertSucceeds(setDoc(doc(db, 'users/t1/pages/trashed'), tomb))
    await assertSucceeds(setDoc(doc(db, 'users/t1/pages/tomb'), { deletedAt: null, updatedAt: 2 }, { merge: true }))
    await assertSucceeds(setDoc(doc(db, 'users/t1/pages/missing'), tomb))
  })

  it('denies a tombstone over a live doc or one without deletedAt', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'users/t2/pages/live'), { title: 'x', deletedAt: null })
      await setDoc(doc(ctx.firestore(), 'users/t2/health/2026-12-16'), { sleep: 7 })
    })
    const db = env.authenticatedContext('t2').firestore()
    await assertFails(setDoc(doc(db, 'users/t2/pages/live'), tomb))
    await assertFails(setDoc(doc(db, 'users/t2/pages/live'), { purgedAt: 1 }, { merge: true }))
    await assertFails(setDoc(doc(db, 'users/t2/health/2026-12-16'), tomb))
  })

  it('leaves ordinary writes and deletes alone', async () => {
    const db = env.authenticatedContext('t3').firestore()
    await assertSucceeds(setDoc(doc(db, 'users/t3/pages/p'), { title: 'x', deletedAt: null }))
    await assertSucceeds(setDoc(doc(db, 'users/t3/pages/p'), { title: 'y' }, { merge: true }))
    await assertSucceeds(deleteDoc(doc(db, 'users/t3/pages/p')))
    await assertSucceeds(deleteDoc(doc(db, 'users/t3/pages/p/versions/v')))
  })

  it('does not let another account write', async () => {
    await assertFails(setDoc(doc(env.authenticatedContext('t4').firestore(), 'users/t3/pages/p'), { title: 'z' }))
  })
})

// @vitest-environment node
import { readFileSync } from 'node:fs'
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { doc, getDoc, setDoc } from 'firebase/firestore'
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

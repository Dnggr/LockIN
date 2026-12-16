import { expect, test } from '@playwright/test'
import { createUser, goOffline, goOnline, openDevice } from './helpers'

// Release test 3 (spec §7): two devices each add 2 glasses offline; after reconnecting both show 4 / 8.
test('release 3: two devices add water offline and converge on the sum', async ({ browser }) => {
  const user = await createUser('rel3')
  const ctxA = await browser.newContext()
  const ctxB = await browser.newContext()
  const a = await openDevice(ctxA, user, 'A')
  const b = await openDevice(ctxB, user, 'B')
  for (const p of [a, b]) await p.getByLabel('Sidebar').getByRole('link', { name: 'Today' }).click()
  const health = (p: typeof a) => p.getByRole('region', { name: 'Health' })

  await goOffline(ctxA)
  await goOffline(ctxB)
  for (const p of [a, b]) {
    const plus = health(p).getByRole('button', { name: 'Add a glass', exact: true })
    await plus.click()
    await plus.click()
    await expect(health(p)).toContainText('2 / 8')
  }
  await goOnline(ctxA)
  await goOnline(ctxB)
  await expect(health(a)).toContainText('4 / 8')
  await expect(health(b)).toContainText('4 / 8')
  await ctxA.close()
  await ctxB.close()
})

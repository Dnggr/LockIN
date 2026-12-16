import { expect, test } from '@playwright/test'
import { createUser, openDevice } from './helpers'

const dayStr = (offset: number) => {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

test('phase 3: a task timer survives a reload, prompts at time up, and Done records the time', async ({ browser }) => {
  const ctx = await browser.newContext()
  await ctx.clock.install()
  const page = await openDevice(ctx, await createUser('p3a'), 'A')

  await page.goto(`/#/tasks/new?deadline=${dayStr(0)}`)
  await page.getByLabel('Title').fill('Focus task')
  await page.getByRole('button', { name: '25 min' }).click()
  await expect(page.getByLabel('Time limit (min)')).toHaveValue('19')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page).toHaveURL(/#\/tasks\/(?!new)[^/?]+/)

  const start = page.getByLabel('Task editor').getByRole('button', { name: 'Start', exact: true })
  await expect(start).toBeEnabled()
  // Hold the clock so the countdown can be read exactly.
  await page.clock.pauseAt(Date.now() + 2000)
  const focusBar = page.getByRole('region', { name: 'Focus timer' })
  await start.click()
  await expect(focusBar).toContainText('Focus task')
  await expect(focusBar).toContainText('19:00')
  await expect(page.getByLabel('Task editor').getByRole('button', { name: 'Timer running' })).toBeDisabled()

  await page.clock.fastForward('05:00')
  await expect(focusBar).toContainText('14:00')

  await page.reload()
  await expect(focusBar).toContainText('Focus task')
  await expect(focusBar).toContainText('14:00')
  // Firestore needs a running clock to load: let it, then wait for the task (Done marks it done there).
  await page.clock.resume()
  await expect(page.getByLabel('Task editor').getByLabel('Title')).toHaveValue('Focus task')

  await page.clock.fastForward('14:00')
  await expect(focusBar).toContainText("Time's up.")
  await focusBar.getByRole('button', { name: 'Done' }).click()
  await expect(focusBar).toHaveCount(0)
  await page.clock.resume()

  await page.goto('/#/tasks?tab=done')
  const row = page.getByRole('tabpanel', { name: 'Done' }).getByRole('listitem', { name: 'Focus task' })
  await expect(row).toBeVisible()
  await expect(row).toContainText('actual 19 min')
})

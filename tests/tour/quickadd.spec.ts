import { test } from '@playwright/test'
import { createUser, openDevice } from '../e2e/helpers'

test('quick add chip shots', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await openDevice(ctx, await createUser('qa'), 'qa')
  await page.goto('/#/tasks')
  const box = page.getByLabel('Add a task')
  await box.fill('Submit report next monday 2pm')
  await page.waitForTimeout(400)
  await page.screenshot({ path: 'tour-shots/ux/80-d-quickadd.png' })
  await page.evaluate(() => localStorage.setItem('lockin.theme', 'light'))
  await page.reload(); await page.waitForTimeout(1500)
  await page.getByLabel('Add a task').fill('Submit report next monday 2pm')
  await page.waitForTimeout(400)
  await page.screenshot({ path: 'tour-shots/ux/81-l-quickadd.png' })
  await page.evaluate(() => localStorage.setItem('lockin.theme', 'dark'))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload(); await page.waitForTimeout(1500)
  await page.getByLabel('Add a task').fill('Submit report next monday 2pm')
  await page.waitForTimeout(400)
  await page.screenshot({ path: 'tour-shots/ux/82-p-quickadd.png' })
})

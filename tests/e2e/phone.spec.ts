import { expect, test } from '@playwright/test'
import { createUser, openDevice } from './helpers'

// openDevice waits for the sidebar's New page button, which a phone does not show: log in wide, then narrow.
const phone = async (page: import('@playwright/test').Page) => { await page.setViewportSize({ width: 390, height: 844 }) }

const noSideways = (page: import('@playwright/test').Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.querySelector('main')!.scrollWidth <= document.querySelector('main')!.clientWidth)

test('phone: a task keeps its title, Today does not scroll sideways, and the bottom bar knows where you are', async ({ browser }) => {
  const page = await openDevice(await browser.newContext(), await createUser('phone'), 'A')
  await phone(page)

  // I3: estimate, date and reminder do not squeeze the title.
  await page.goto('/#/tasks?tab=nodate')
  const box = page.getByLabel('Add a task')
  await box.fill('Pay the rent for the apartment in 3 days')
  await box.press('Enter')
  await page.getByRole('tab', { name: /Upcoming/ }).click()
  const row = page.getByRole('tabpanel', { name: 'Upcoming' }).getByRole('listitem').first()
  await expect(row).toBeVisible()
  const title = await row.getByRole('link').first().boundingBox()
  expect(title!.width).toBeGreaterThan(150)
  expect(await noSideways(page)).toBe(true)

  // I4: a long goal name and a big target stay inside the column.
  await page.goto('/#/motivation')
  await page.getByLabel('Goal name').fill('Save money for a new laptop and accessories')
  await page.getByLabel('Target').fill('50000')
  await page.getByLabel('Unit').fill('PHP')
  await page.getByRole('button', { name: 'Add goal' }).click()
  await page.goto('/#/today')
  await expect(page.getByRole('region', { name: 'Goals' })).toContainText('PHP')
  expect(await noSideways(page)).toBe(true)

  // M3: the bar keeps a tab bold on the pages under it.
  const bar = page.getByRole('navigation', { name: 'Bottom bar' })
  await page.goto('/#/focus')
  await expect(bar.getByRole('link', { name: 'More' })).toHaveAttribute('aria-current', 'page')
  await page.goto('/#/health')
  await expect(bar.getByRole('link', { name: 'More' })).toHaveAttribute('aria-current', 'page')
  await page.goto('/#/notes')
  await expect(bar.getByRole('link', { name: 'Notes' })).toHaveAttribute('aria-current', 'page')
})

test('phone: the first tap on a focus bar button after a reload works (I5)', async ({ browser }) => {
  const page = await openDevice(await browser.newContext({ hasTouch: true }), await createUser('tap'), 'A')
  await phone(page)
  await page.goto('/#/focus')
  await page.getByRole('button', { name: 'Start Pomodoro' }).click()
  const bar = page.getByRole('region', { name: 'Focus timer' })
  await expect(bar).toBeVisible()
  await page.reload()
  await expect(bar).toBeVisible()
  const stop = bar.getByRole('button', { name: 'Stop' })
  const before = await stop.boundingBox()
  await page.touchscreen.tap(before!.x + 5, before!.y + 5)
  await expect(bar).toHaveCount(0)
})

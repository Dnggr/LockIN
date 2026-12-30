import { expect, test, type Page } from '@playwright/test'
import { createUser, openDevice } from './helpers'

/** Every animation the page starts through the browser's animation API, by its first step. */
const watch = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { moves: string[] }
  w.moves = []
  const real = Element.prototype.animate
  Element.prototype.animate = function (frames, options) {
    const f = Array.isArray(frames) ? frames[0] : frames
    w.moves.push(`${(this as HTMLElement).dataset?.taskId ? 'task' : (this as HTMLElement).dataset?.key ? 'event' : 'stage' in ((this as HTMLElement).dataset ?? {}) ? 'stage' : this.tagName} ${String(f?.transform ?? JSON.stringify(f?.clipPath))}`)
    return real.call(this, frames, options)
  }
})
const moves = (page: Page) => page.evaluate(() => (window as unknown as { moves: string[] }).moves.splice(0))
const setMotion = async (page: Page, m: string) => { await page.evaluate((x) => localStorage.setItem('lockin.motion', x), m); await page.reload() }
const add = async (page: Page, title: string) => { await page.getByLabel('Add a task').fill(`${title} today`); await page.getByLabel('Add a task').press('Enter'); await expect(page.getByLabel(`Done: ${title}`)).toBeVisible() }

test('finishing the last task of today: confetti that lets clicks through and goes away', async ({ browser }) => {
  const page = await openDevice(await browser.newContext({ viewport: { width: 1280, height: 800 } }), await createUser('fx'), 'A')
  await setMotion(page, 'on')
  await page.goto('/#/tasks?tab=today')
  await watch(page)
  await add(page, 'One')
  await add(page, 'Two')
  expect((await moves(page)).some((m) => m.startsWith('task translateY(-8px)'))).toBe(true)
  await page.getByLabel('Done: One').click()
  await expect(page.locator('canvas[data-effects]')).toHaveCount(1)
  await expect(page.locator('canvas[data-effects]')).toHaveCount(0)
  await page.getByLabel('Done: Two').click()
  await expect(page.locator('canvas[data-effects]')).toHaveCount(1)
  // Undo is reached under the confetti.
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByLabel('Done: Two')).toBeVisible()
  await expect(page.locator('canvas[data-effects]')).toHaveCount(0)

  for (const m of ['reduced', 'off']) {
    await setMotion(page, m)
    await page.getByLabel('Done: Two').click()
    await page.waitForTimeout(250)
    await expect(page.locator('canvas[data-effects]')).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(page.getByLabel('Done: Two')).toBeVisible()
  }
})

test('calendar, strip and theme move; nothing moves when off; a phone never scrolls sideways', async ({ browser }) => {
  const page = await openDevice(await browser.newContext({ viewport: { width: 1280, height: 800 } }), await createUser('fx'), 'A')
  await setMotion(page, 'on')
  await watch(page)
  await page.getByLabel('Sidebar').getByRole('link', { name: 'Calendar' }).click()
  await expect(page.getByRole('group', { name: 'Month' })).toBeVisible()
  expect((await moves(page)).filter((m) => m.startsWith('SPAN translateY('))).toHaveLength(1)
  await page.getByRole('button', { name: 'Next month' }).click()
  await page.getByRole('button', { name: 'Previous month' }).click()
  await page.getByRole('button', { name: 'Week', exact: true }).click()
  expect(await moves(page)).toEqual(['stage translateX(32px)', 'stage translateX(-32px)', 'stage scale(0.98)'])
  await page.getByLabel('Quick add an event').fill('Lab today 10am')
  await page.getByLabel('Quick add an event').press('Enter')
  await expect(page.getByRole('button', { name: /^Lab/ })).toBeVisible()
  expect(await moves(page)).toEqual(['event scale(0.9)'])

  await page.getByLabel('Sidebar').getByRole('link', { name: 'Settings' }).click()
  await page.getByText('Forest', { exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'forest')
  await expect.poll(async () => (await moves(page)).some((m) => m.startsWith('HTML') && m.includes('circle(0'))).toBe(true)
  await page.getByText('Light', { exact: true }).click()
  await page.getByText('Nord', { exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'nord')
  await expect(page.getByRole('radio', { name: 'Nord' })).toBeChecked()

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/calendar?view=day')
  for (let i = 0; i < 4; i++) {
    await page.getByRole('button', { name: 'Next day' }).click()
    await page.waitForTimeout(30)
    expect(await page.evaluate(() => [document.documentElement, document.querySelector('main')!].every((e) => e.scrollWidth <= e.clientWidth))).toBe(true)
  }
  await setMotion(page, 'off')
  await watch(page)
  await page.getByRole('button', { name: 'Next day' }).click()
  await page.getByRole('button', { name: 'Month', exact: true }).click()
  await expect(page.getByRole('group', { name: 'Month' })).toBeVisible()
  expect(await moves(page)).toEqual([])
})

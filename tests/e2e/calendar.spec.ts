import { expect, test, type Page } from '@playwright/test'
import { createUser, openDevice } from './helpers'

const dayStr = (offset: number) => {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Week view of the current week; makes a task with a deadline on `day` through the "+" draft. */
async function addTask(page: Page, day: string, title: string) {
  await page.goto(`/#/calendar?view=week&d=${day}`)
  await page.getByRole('link', { name: `Add task on ${day}` }).click()
  await page.getByLabel('Title').fill(title)
  await page.getByRole('button', { name: '25 min' }).click()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page).toHaveURL(/#\/tasks\/[^/?]+/)
  await page.goto(`/#/calendar?view=week&d=${day}`)
}

const cellBox = async (page: Page, day: string) => (await page.locator(`[data-day="${day}"]`).boundingBox())!

async function setup(browser: import('@playwright/test').Browser, hasTouch: boolean) {
  const ctx = await browser.newContext({ hasTouch, viewport: { width: 1280, height: 800 } })
  const page = await openDevice(ctx, await createUser('cal'), 'A')
  // Two days of the same week, both on screen: today and the next day, or the previous when today ends the week.
  const from = dayStr(0)
  const to = new Date().getDay() === 0 ? dayStr(-1) : dayStr(1)
  await addTask(page, from, 'Drag me')
  // The route fade moves the pane for 160 ms; a drag measures rects, so start once it has settled.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)))
  return { page, from, to }
}

test('mouse: dragging a chip to another day reschedules it, a click opens it', async ({ browser }) => {
  const { page, from, to } = await setup(browser, false)
  const chip = page.locator(`[data-day="${from}"]`).getByRole('button', { name: 'Drag me' })
  const a = (await chip.boundingBox())!
  const b = await cellBox(page, to)
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 })
  await page.mouse.up()
  await expect(page.locator(`[data-day="${to}"]`).getByRole('button', { name: 'Drag me' })).toBeVisible()
  await expect(page.locator(`[data-day="${from}"]`).getByRole('button', { name: 'Drag me' })).toHaveCount(0)
  await page.locator(`[data-day="${to}"]`).getByRole('button', { name: 'Drag me' }).click()
  await expect(page).toHaveURL(/#\/tasks\/[^/?]+/)
  // Phase 2 check: the new day is what Tasks shows.
  await expect(page.getByRole('complementary', { name: 'Task editor' }).getByLabel('Deadline')).toHaveValue(to)
})

test('touch: long-pressing a chip and moving it to another day reschedules it', async ({ browser }) => {
  const { page, from, to } = await setup(browser, true)
  const chip = page.locator(`[data-day="${from}"]`).getByRole('button', { name: 'Drag me' })
  const a = (await chip.boundingBox())!
  const b = await cellBox(page, to)
  const cdp = await page.context().newCDPSession(page)
  const pt = (x: number, y: number) => [{ x, y, id: 1 }]
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: { x: number; y: number; id: number }[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points })
  const sx = a.x + a.width / 2
  const sy = a.y + a.height / 2
  await send('touchStart', pt(sx, sy))
  await page.waitForTimeout(400) // past the 250 ms press delay
  for (let i = 1; i <= 8; i++) {
    await send('touchMove', pt(sx + ((b.x + b.width / 2 - sx) * i) / 8, sy + ((b.y + b.height / 2 - sy) * i) / 8))
    await page.waitForTimeout(20)
  }
  await send('touchEnd', [])
  await expect(page.locator(`[data-day="${to}"]`).getByRole('button', { name: 'Drag me' })).toBeVisible()
})

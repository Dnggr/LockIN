import { expect, test, type Locator, type Page } from '@playwright/test'
import { createUser, openDevice } from './helpers'

const dayStr = (offset: number) => {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const from = dayStr(0)
/** Another day of the same week, whichever day today is. */
const to = new Date().getDay() === 0 ? dayStr(-1) : dayStr(1)
const hours = (page: Page, day: string) => page.getByTestId(`hours-${day}`)
const lane = (page: Page, day: string) => page.locator(`[data-drop="lane"][data-day="${day}"]`)

async function week(browser: import('@playwright/test').Browser, hasTouch = false) {
  const ctx = await browser.newContext({ hasTouch, viewport: { width: 1280, height: 800 } })
  const user = await createUser('cal')
  const page = await openDevice(ctx, user, 'A')
  await page.goto(`/#/calendar?view=week&d=${from}`)
  await page.locator('[data-scroll]').evaluate((e) => { e.scrollTop = 8 * 48 })
  return { page, user }
}
/** Where an hour is on the screen. */
async function at(page: Page, day: string, hour: number) {
  const b = (await hours(page, day).boundingBox())!
  return { x: b.x + b.width / 2, y: b.y + hour * 48 }
}
async function drag(page: Page, a: { x: number; y: number }, b: { x: number; y: number }) {
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(b.x, b.y, { steps: 8 })
  await page.mouse.up()
}
const center = async (l: Locator) => { const b = (await l.boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 } }

test('mouse: draw an event, move it, pull its edge, undo, and it is there after a reload and on another device', async ({ browser }) => {
  const { page, user } = await week(browser)
  await drag(page, await at(page, from, 10), await at(page, from, 11.5))
  const form = page.getByRole('dialog', { name: 'New event' })
  await expect(form.getByLabel('Start time')).toHaveValue('10:00')
  await expect(form.getByLabel('End time')).toHaveValue('11:30')
  await form.getByLabel('Event title').fill('Lab')
  await form.getByLabel('Event title').press('Enter')
  await expect(hours(page, from).getByRole('button', { name: 'Lab, 10:00 AM to 11:30 AM' })).toBeVisible()

  await drag(page, await at(page, from, 10.5), await at(page, to, 13.5))
  const block = hours(page, to).getByRole('button', { name: 'Lab, 1:00 PM to 2:30 PM' })
  await expect(block).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const b = (await block.boundingBox())!
  await drag(page, { x: b.x + b.width / 2, y: b.y + b.height - 3 }, await at(page, to, 15))
  await expect(hours(page, to).getByRole('button', { name: 'Lab, 1:00 PM to 3:00 PM' })).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(block).toBeVisible()

  await page.reload()
  await expect(block).toBeVisible()
  const other = await openDevice(await browser.newContext({ viewport: { width: 1280, height: 800 } }), user, 'B')
  await other.goto(`/#/calendar?view=week&d=${from}`)
  await expect(hours(other, to).getByRole('button', { name: 'Lab, 1:00 PM to 2:30 PM' })).toBeVisible()
})

test('a repeating event: one day deleted, then all; Trash brings the series back', async ({ browser }) => {
  const { page } = await week(browser)
  const quick = page.getByLabel('Quick add an event')
  await quick.fill('Gym every day 9am for 30 min')
  await expect(page.getByText(/9:00 AM to 9:30 AM, every day/)).toBeVisible()
  await quick.press('Enter')
  await page.goto(`/#/calendar?view=agenda&d=${from}`)
  const gyms = page.getByRole('group', { name: 'Agenda' }).getByRole('button', { name: /Gym/ })
  // Added after 9:00 it may start tomorrow.
  await expect.poll(() => gyms.count()).toBeGreaterThan(27)
  const all = await gyms.count()
  await gyms.nth(3).click()
  await page.getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('dialog', { name: 'Delete repeating event' }).getByRole('button', { name: 'Delete' }).click()
  await expect(gyms).toHaveCount(all - 1)
  await gyms.nth(0).click()
  await page.getByRole('button', { name: 'Delete' }).click()
  await page.getByLabel('All events').check()
  await page.getByRole('dialog', { name: 'Delete repeating event' }).getByRole('button', { name: 'Delete' }).click()
  await expect(gyms).toHaveCount(0)
  await page.goto('/#/trash')
  await page.getByRole('region', { name: 'Events' }).getByRole('button', { name: 'Restore' }).click()
  await page.goto(`/#/calendar?view=agenda&d=${from}`)
  await expect(gyms).toHaveCount(all - 1)
})

test('a task: from the row above onto an hour, and a click opens it', async ({ browser }) => {
  const { page } = await week(browser)
  await page.goto(`/#/tasks/new?deadline=${from}&title=Essay`)
  await page.getByRole('button', { name: '25 min' }).click()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page).toHaveURL(/#\/tasks\/[^/?]+\?/)
  await page.goto(`/#/calendar?view=week&d=${from}`)
  await page.locator('[data-scroll]').evaluate((e) => { e.scrollTop = 8 * 48 })
  await drag(page, await center(lane(page, from).getByRole('button', { name: 'Essay' })), await at(page, to, 12))
  const block = hours(page, to).getByRole('button', { name: 'Essay, 12:00 PM to 12:25 PM' })
  await expect(block).toBeVisible()
  await block.click()
  const editor = page.getByRole('complementary', { name: 'Task editor' })
  await expect(editor.getByLabel('Deadline')).toHaveValue(to)
  await expect(editor.getByLabel('Start time')).toHaveValue('12:00')
})

test('touch: a press picks an event up, a swipe scrolls, a tap opens the form', async ({ browser }) => {
  const { page } = await week(browser, true)
  await page.getByLabel('Quick add an event').fill('Class today 11am')
  await page.getByLabel('Quick add an event').press('Enter')
  await expect(hours(page, from).getByRole('button', { name: /^Class/ })).toBeVisible()
  const cdp = await page.context().newCDPSession(page)
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: { x: number; y: number }) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ ...p, id: 1 }] : [] })
  const path = async (a: { x: number; y: number }, b: { x: number; y: number }, hold: number) => {
    await send('touchStart', a)
    await page.waitForTimeout(hold)
    for (let i = 1; i <= 8; i++) {
      await send('touchMove', { x: a.x + ((b.x - a.x) * i) / 8, y: a.y + ((b.y - a.y) * i) / 8 })
      await page.waitForTimeout(20)
    }
    await send('touchEnd')
  }
  await path(await at(page, from, 11.5), await at(page, to, 13.5), 400)
  await expect(hours(page, to).getByRole('button', { name: 'Class, 1:00 PM to 2:00 PM' })).toBeVisible()

  const top = () => page.locator('[data-scroll]').evaluate((e) => e.scrollTop)
  const before = await top()
  await path(await at(page, from, 14), await at(page, from, 11), 0)
  await expect.poll(top).toBeGreaterThan(before + 40)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.waitForTimeout(300)
  const tap = await at(page, from, 15.2)
  await page.touchscreen.tap(tap.x, tap.y)
  await expect(page.getByRole('dialog', { name: 'New event' }).getByLabel('Start time')).toHaveValue('15:00')
})

test('a calendar file goes out and comes back once', async ({ browser }) => {
  const { page } = await week(browser)
  await page.getByLabel('Quick add an event').fill('Exam today 2pm at Room 204')
  await page.getByLabel('Quick add an event').press('Enter')
  await expect(hours(page, from).getByRole('button', { name: /^Exam/ })).toBeVisible()
  await page.getByRole('button', { name: 'Edit Personal' }).click()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export .ics' }).click()])
  expect(download.suggestedFilename()).toBe('Personal.ics')
  const file = await download.path()
  await page.getByRole('button', { name: 'Cancel' }).click()
  const { readFileSync } = await import('node:fs')
  const text = readFileSync(file, 'utf8')
  expect(text).toContain('LOCATION:Room 204')
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  const box = page.getByRole('dialog', { name: 'Import a calendar' })
  await box.getByLabel('Calendar file').setInputFiles({ name: 'a.ics', mimeType: 'text/calendar', buffer: Buffer.from(text) })
  await box.getByRole('button', { name: 'Import' }).click()
  await expect(page.getByText('Added 0 events. 1 was already here or in Trash.')).toBeVisible()
})

import { expect, test, type Page } from '@playwright/test'
import { createUser, openDevice } from '../e2e/helpers'

const title = (p: Page) => p.getByRole('textbox', { name: 'Title', exact: true })
const side = (p: Page) => p.getByLabel('Sidebar')

test('journal shots', async ({ browser }) => {
  test.setTimeout(120_000)
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await openDevice(ctx, await createUser('jr'), 'jr')

  await page.goto('/#/settings')
  await page.getByLabel('Journal template').selectOption('builtin:Meeting notes')
  await page.waitForTimeout(500)

  // Two quick clicks make one note and one root.
  const link = side(page).getByRole('link', { name: 'Journal' })
  await link.dblclick()
  await expect(page).toHaveURL(/#\/page\//)
  await expect(title(page)).toHaveValue(/^Journal — \w{3}, \w{3} \d{1,2}, \d{4}$/)
  await expect(page.locator('.ProseMirror h2').first()).toHaveText('Attendees')
  const first = page.url()
  await page.waitForTimeout(1500)
  expect(await side(page).getByText(/^Journal — /).count()).toBe(1)
  expect(await side(page).getByRole('button', { name: /^Journal$/ }).count() + await side(page).getByText('Journal', { exact: true }).count()).toBeGreaterThan(0)

  // g j finds the same note.
  await page.goto('/#/tasks')
  await page.waitForTimeout(500)
  await page.keyboard.press('g')
  await page.keyboard.press('j')
  await expect(page).toHaveURL(first)
  await page.reload()
  await expect(title(page)).toHaveValue(/^Journal — /)
  await page.waitForTimeout(1500)
  expect(await side(page).getByText(/^Journal — /).count()).toBe(1)

  for (const theme of ['dark', 'light']) {
    await page.evaluate((t) => localStorage.setItem('lockin.theme', t), theme)
    await page.reload()
    await page.waitForTimeout(1200)
    const t = theme[0]
    await page.screenshot({ path: `tour-shots/ux/C1-${t}-journal-note.png` })
    await page.screenshot({ path: `tour-shots/ux/C2-${t}-sidebar.png`, clip: { x: 0, y: 0, width: 320, height: 420 } })
    await page.goto('/#/settings')
    await page.waitForTimeout(800)
    await page.getByLabel('Journal template').scrollIntoViewIfNeeded()
    await page.screenshot({ path: `tour-shots/ux/C3-${t}-settings.png` })
    await page.goto(first.replace(/^.*?#/, '/#'))
  }

  const pp = page
  await pp.evaluate(() => localStorage.setItem('lockin.theme', 'dark'))
  await pp.setViewportSize({ width: 390, height: 844 })
  await pp.goto('/#/more')
  await pp.waitForTimeout(800)
  await pp.screenshot({ path: 'tour-shots/ux/C4-d-phone-more.png' })
  await pp.getByRole('link', { name: 'Journal' }).click()
  await expect(pp).toHaveURL(/#\/page\//)
  await pp.waitForTimeout(800)
  await pp.screenshot({ path: 'tour-shots/ux/C5-d-phone-note.png' })
  await pp.evaluate(() => localStorage.setItem('lockin.theme', 'light'))
  await pp.goto('/#/more')
  await pp.reload()
  await pp.waitForTimeout(800)
  await pp.screenshot({ path: 'tour-shots/ux/C4-l-phone-more.png' })
})

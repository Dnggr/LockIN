import { expect, test, type Page } from '@playwright/test'
import { createUser, editor, newPage, openDevice } from '../e2e/helpers'

const title = (p: Page) => p.getByRole('textbox', { name: 'Title', exact: true })

async function shoot(page: Page, tag: string, hostId: string, targetId: string) {
  await page.goto(`/#/page/${hostId}`)
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `tour-shots/ux/B2-${tag}-link-and-missing.png` })
  await page.goto(`/#/page/${targetId}`)
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `tour-shots/ux/B3-${tag}-linked-from.png` })
  await page.screenshot({ path: `tour-shots/ux/B4-${tag}-pinned.png`, clip: { x: 0, y: 0, width: 320, height: 420 } })
  await page.goto(`/#/page/${hostId}`)
  await page.waitForTimeout(800)
  await editor(page).click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('[[')
  await expect(page.getByRole('listbox', { name: 'Link to a note' })).toBeVisible()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `tour-shots/ux/B1-${tag}-suggestions.png` })
  await page.keyboard.press('Escape')
}

test('note link shots', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await openDevice(ctx, await createUser('lnk'), 'lnk')
  const ids: Record<string, string> = {}
  for (const t of ['Garden plans', 'Trip to Cebu', 'Reading list', 'Old idea']) {
    ids[t] = await newPage(page)
    await title(page).fill(t)
    await page.waitForTimeout(300)
  }
  ids.Host = await newPage(page)
  await title(page).fill('Weekend planning')
  await title(page).press('Enter')
  await page.keyboard.type('Pick seeds from ')
  const pick = async (q: string) => {
    await page.keyboard.type('[[' + q)
    await page.getByRole('option').first().click()
  }
  await pick('Garden')
  await page.keyboard.type('and book the ')
  await pick('Trip')
  await page.keyboard.type('also revive the ')
  await pick('Old')
  await page.waitForTimeout(3000)
  // Trash the target of the third link, and pin one note.
  const side = page.getByLabel('Sidebar')
  await side.getByRole('button', { name: 'More actions for Old idea' }).click({ force: true })
  await page.getByRole('menuitem', { name: 'Move to Trash' }).click()
  await side.getByRole('button', { name: 'More actions for Garden plans' }).click({ force: true })
  await page.getByRole('menuitem', { name: 'Pin to top' }).click()
  await page.waitForTimeout(600)

  await shoot(page, 'd', ids.Host, ids['Garden plans'])
  await page.evaluate(() => localStorage.setItem('lockin.theme', 'light'))
  await page.reload()
  await page.waitForTimeout(1500)
  await shoot(page, 'l', ids.Host, ids['Garden plans'])
  await page.evaluate(() => localStorage.setItem('lockin.theme', 'dark'))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await page.waitForTimeout(1500)
  await page.goto(`/#/page/${ids.Host}`)
  await page.waitForTimeout(800)
  await editor(page).click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('[[')
  await expect(page.getByRole('listbox', { name: 'Link to a note' })).toBeVisible()
  await page.waitForTimeout(300)
  await page.screenshot({ path: 'tour-shots/ux/B5-p-suggestions-390.png' })
})

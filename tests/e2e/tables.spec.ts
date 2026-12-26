import { expect, test, type Page } from '@playwright/test'
import { editor, newPage } from './helpers'

const local = async (browser: import('@playwright/test').Browser, viewport?: { width: number; height: number }) => {
  const ctx = await browser.newContext({ viewport })
  await ctx.addInitScript(() => localStorage.setItem('lockin.mode', 'local'))
  const page = await ctx.newPage()
  await page.goto('/')
  return page
}
const size = async (page: Page) => [await editor(page).locator('tr').count(), await editor(page).locator('tr').first().locator('th, td').count()]
const act = async (page: Page, name: string) => {
  await page.getByRole('button', { name: 'Table', exact: true }).click()
  await page.getByRole('menuitem', { name }).click()
}

test('a table: add, type with Tab, change rows and columns, keep after a reload, delete, undo', async ({ browser }) => {
  const page = await local(browser)
  await newPage(page)
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Costs')
  await editor(page).click()
  await page.getByRole('button', { name: 'Table', exact: true }).click()
  expect(await size(page)).toEqual([3, 3])
  for (const word of ['Item', 'Price', 'Shop', 'Tent', '120', 'Decathlon', 'Rope', '15', 'Market', 'Fifth row']) {
    await page.keyboard.type(word)
    if (word !== 'Fifth row') await page.keyboard.press('Tab')
  }
  // Tab in the last cell made a row.
  expect(await size(page)).toEqual([4, 3])
  await expect(editor(page).locator('tr').nth(1).locator('td').nth(1)).toHaveText('120')

  await act(page, 'Add column right')
  await act(page, 'Add row above')
  expect(await size(page)).toEqual([5, 4])
  await act(page, 'Delete row')
  await act(page, 'Delete column')
  expect((await size(page))[0]).toBe(4)

  // Esc closes the menu, and typing goes on in the note.
  await editor(page).getByText('Tent').click()
  await page.getByRole('button', { name: 'Table', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: 'Add row above' })).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(page.getByRole('menuitem', { name: 'Delete table' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await page.keyboard.press('End')
  await page.keyboard.type(' big')
  await expect(editor(page).getByText('Tent big')).toBeVisible()

  await page.waitForTimeout(2500) // autosave
  await page.reload()
  await expect(editor(page).getByText('Tent big')).toBeVisible()
  expect((await size(page))[0]).toBe(4)

  await editor(page).getByText('Tent big').click()
  await act(page, 'Delete table')
  await expect(editor(page).locator('table')).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(editor(page).getByText('Tent big')).toBeVisible()
  await page.context().close()
})

test('phone: a wide table scrolls in its own box, and the menu stays on the screen', async ({ browser }) => {
  const page = await local(browser, { width: 360, height: 640 })
  await page.getByRole('navigation', { name: 'Bottom bar' }).getByText('Notes').click()
  await page.getByRole('button', { name: 'Create your first page' }).click()
  await editor(page).click()
  await page.getByRole('button', { name: 'Table', exact: true }).click()
  for (let i = 0; i < 3; i++) await act(page, 'Add column right')
  const box = editor(page).locator('.tableWrapper')
  expect(await box.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
  expect(await page.evaluate(() => document.querySelector('main')!.scrollWidth <= document.querySelector('main')!.clientWidth)).toBe(true)
  await page.keyboard.type('Friday')
  await page.getByRole('button', { name: 'Table', exact: true }).click()
  const menu = (await page.getByRole('menu').boundingBox())!
  expect(menu.x).toBeGreaterThanOrEqual(0)
  expect(menu.x + menu.width).toBeLessThanOrEqual(360)
  expect(menu.y + menu.height).toBeLessThanOrEqual(640)
  await page.screenshot({ path: 'test-results/table-phone.png' })
  await page.context().close()
})

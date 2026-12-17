import { expect, test } from '@playwright/test'
import { createUser, editor, newPage, openDevice, typeInEditor } from './helpers'

test('Ctrl+K from inside the editor finds a note by its text, and Enter opens it', async ({ browser }) => {
  const ctx = await browser.newContext()
  const page = await openDevice(ctx, await createUser('search'), 'A')
  const sidebar = page.getByLabel('Sidebar')

  await newPage(page)
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Groceries')
  await typeInEditor(page, 'buy oat milk')
  await sidebar.getByRole('link', { name: 'Today' }).click()

  await newPage(page)
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Garden')
  await typeInEditor(page, 'plant zucchini seeds')

  // Focus is in the editor here; the shortcut must still open the dialog.
  await page.keyboard.press('Control+K')
  const dialog = page.getByRole('dialog', { name: 'Search' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByPlaceholder('Search notes or type a command')).toBeFocused()
  await dialog.getByPlaceholder('Search notes or type a command').fill('oat')
  await expect(dialog.getByRole('option')).toHaveCount(1)
  await page.keyboard.press('Enter')

  await expect(dialog).toBeHidden()
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue('Groceries')
  await expect(editor(page)).toContainText('oat milk')
})

test('palette actions and single-key shortcuts', async ({ browser }) => {
  const ctx = await browser.newContext()
  const page = await openDevice(ctx, await createUser('palette'), 'A')

  await page.getByLabel('Sidebar').getByRole('link', { name: 'Today' }).click()
  await page.keyboard.press('Control+K')
  const dialog = page.getByRole('dialog', { name: 'Search' })
  await dialog.getByPlaceholder('Search notes or type a command').fill('new task')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#\/tasks$/)
  await expect(page.getByLabel('Add a task')).toBeFocused()

  // Typing in the box never fires a shortcut.
  await page.keyboard.type('?gt n')
  await expect(page.getByLabel('Add a task')).toHaveValue('?gt n')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.getByLabel('Add a task').blur()
  await page.keyboard.press('g')
  await page.keyboard.press('h')
  await expect(page).toHaveURL(/#\/health$/)
  await page.keyboard.press('?')
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await expect(sheet).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await page.keyboard.press('n')
  await expect(page).toHaveURL(/#\/page\//)
})

test('phone width: the end of a long page scrolls clear of the bottom bar', async ({ browser }) => {
  const ctx = await browser.newContext()
  const page = await openDevice(ctx, await createUser('phonescroll'), 'A')
  await page.setViewportSize({ width: 390, height: 600 })
  for (const path of ['/settings', '/tasks']) {
    await page.goto(path)
    await expect(page.locator('main .fx-route')).toBeVisible()
    await page.waitForTimeout(400)
    const m = await page.evaluate(() => {
      const main = document.querySelector('main') as HTMLElement
      main.scrollTop = main.scrollHeight
      const nav = document.querySelector('nav[aria-label="Bottom bar"]') as HTMLElement
      const wrap = main.firstElementChild!.lastElementChild as HTMLElement
      return { navTop: nav.getBoundingClientRect().top, wrapBottom: wrap.getBoundingClientRect().bottom, scrollHeight: main.scrollHeight, clientHeight: main.clientHeight, pad: getComputedStyle(main).paddingBottom }
    })
    // Whole wrapper (hence the last control) ends above the nav once scrolled to the end.
    expect(m.wrapBottom, JSON.stringify({ path, ...m })).toBeLessThanOrEqual(m.navTop + 1)
  }
})

test('palette Enter opens the searched note, not an action that merely contains the word', async ({ browser }) => {
  const ctx = await browser.newContext()
  const page = await openDevice(ctx, await createUser('paletteenter'), 'A')
  await newPage(page)
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Water plan')
  await expect(page.getByLabel('Sidebar').getByRole('link', { name: 'Water plan' })).toBeVisible()
  await page.getByLabel('Sidebar').getByRole('link', { name: 'Today' }).click()
  await page.keyboard.press('Control+K')
  const dialog = page.getByRole('dialog', { name: 'Search' })
  await dialog.getByPlaceholder('Search notes or type a command').fill('water')
  await expect(dialog.getByRole('option', { name: /Water plan/ })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue('Water plan')
})

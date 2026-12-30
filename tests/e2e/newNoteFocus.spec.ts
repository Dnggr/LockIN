import { expect, test } from '@playwright/test'
import { createUser, editor, openDevice, openNotes } from './helpers'

test('typing right after a new page or the journal opens goes into it, not into shortcuts', async ({ browser }) => {
  const ctx = await browser.newContext()
  const page = await openDevice(ctx, await createUser('focus'), 'A')
  const title = page.getByRole('textbox', { name: 'Title', exact: true })
  const sidebar = page.getByLabel('Sidebar')

  // + : the title takes focus. Every "n" and Enter below would otherwise start another note.
  await page.getByRole('button', { name: 'New page' }).click()
  await expect(title).toBeFocused()
  await page.keyboard.type('Nothing new here')
  await expect(title).toHaveValue('Nothing new here')
  await expect(title).toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.type('and more notes')
  await expect(editor(page)).toContainText('and more notes')

  // n outside any field opens a note whose title is focused.
  await sidebar.getByRole('link', { name: 'Today' }).click()
  await page.keyboard.press('n')
  await expect(title).toBeFocused()
  await page.keyboard.type('Second note')
  await expect(title).toHaveValue('Second note')

  // The journal focuses the body.
  await sidebar.getByRole('link', { name: 'Journal' }).click()
  await expect(editor(page)).toBeFocused()
  await page.keyboard.type('Today I went running and felt good')
  await expect(editor(page)).toContainText('Today I went running and felt good')

  // Only the two notes and the journal exist: no stray Untitled notes.
  await expect(sidebar.getByRole('link', { name: 'Untitled' })).toHaveCount(0)
})

test('keyboard: one tab stop per note row, a skip link, and a menu that follows the arrow keys', async ({ browser }) => {
  const ctx = await browser.newContext()
  const page = await openDevice(ctx, await createUser('kbd'), 'A')
  const sidebar = page.getByLabel('Sidebar')
  const title = page.getByRole('textbox', { name: 'Title', exact: true })
  for (const name of ['One', 'Two', 'Three']) {
    await page.getByRole('button', { name: 'New page' }).click()
    await expect(title).toBeFocused()
    await page.keyboard.type(name)
  }
  await openNotes(page)
  await page.evaluate(() => window.__lockinTest!.commitLocal())
  await page.reload()
  await expect(sidebar.getByRole('link', { name: 'Three' })).toBeVisible()

  // The strip: skip link, Search, Today, Notes. Then its last icon, New page and three rows.
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
  for (let i = 0; i < 3; i++) await page.keyboard.press('Tab')
  await expect(sidebar.getByRole('link', { name: 'Notes', exact: true })).toBeFocused()
  await sidebar.getByRole('link', { name: 'Settings' }).focus()
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab')

  // A row: open its menu from the keyboard, walk it, and Esc returns to the row.
  const row = sidebar.getByRole('link', { name: 'Three' })
  await expect(row).toBeFocused()
  await page.keyboard.press('Shift+F10')
  const items = page.getByRole('menu').getByRole('menuitem')
  await expect(items.first()).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(items.nth(1)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(row).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(sidebar.getByRole('link', { name: 'Two' })).toBeFocused()
})

test('Moved to Trash can be undone from the toast', async ({ browser }) => {
  const ctx = await browser.newContext()
  const page = await openDevice(ctx, await createUser('undo'), 'A')
  const sidebar = page.getByLabel('Sidebar')
  await page.getByRole('button', { name: 'New page' }).click()
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toBeFocused()
  await page.keyboard.type('Keep me')
  await expect(sidebar.getByRole('link', { name: 'Keep me' })).toBeVisible()
  await sidebar.getByRole('button', { name: 'More actions for Keep me' }).click({ force: true })
  await page.getByRole('menuitem', { name: 'Move to Trash' }).click()
  await expect(sidebar.getByRole('link', { name: 'Keep me' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(sidebar.getByRole('link', { name: 'Keep me' })).toBeVisible()
})

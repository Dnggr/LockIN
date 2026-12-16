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
  await expect(dialog.getByPlaceholder('Search notes')).toBeFocused()
  await dialog.getByPlaceholder('Search notes').fill('oat')
  await expect(dialog.getByRole('option')).toHaveCount(1)
  await page.keyboard.press('Enter')

  await expect(dialog).toBeHidden()
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue('Groceries')
  await expect(editor(page)).toContainText('oat milk')
})

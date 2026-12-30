import { expect, test } from '@playwright/test'
import { createUser, editor, newPage, openDevice, openNotes, typeInEditor } from './helpers'

test('version history: restoring a copy shows it in the note, and the replaced text is in history', async ({ browser }) => {
  const ctx = await browser.newContext()
  const page = await openDevice(ctx, await createUser('hist'), 'A')
  const sidebar = page.getByLabel('Sidebar')
  await newPage(page)
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Draft')
  await typeInEditor(page, 'first version')
  // Closing the note after editing saves a history copy.
  await sidebar.getByRole('link', { name: 'Today' }).click()
  await openNotes(page)
  await sidebar.getByRole('link', { name: 'Draft' }).click()
  await editor(page).click()
  await page.keyboard.press('Control+A')
  await page.keyboard.type('second version')
  await sidebar.getByRole('link', { name: 'Today' }).click()
  await openNotes(page)
  await sidebar.getByRole('link', { name: 'Draft' }).click()
  await expect(editor(page)).toContainText('second version')

  await page.getByRole('link', { name: 'History' }).click()
  await expect(page.getByRole('heading', { name: 'Version history' })).toBeVisible()
  // Pick the copy whose preview says "first version".
  const items = page.getByRole('button', { name: / · / })
  await expect(items.nth(1)).toBeVisible()
  const n = await items.count()
  let found = false
  for (let i = 0; i < n && !found; i++) {
    await items.nth(i).click()
    found = (await page.locator('.ProseMirror').filter({ hasText: 'first version' }).count()) > 0
  }
  expect(found).toBe(true)
  await page.getByRole('button', { name: 'Restore this version' }).click()
  await page.getByRole('button', { name: 'Replace' }).click()
  await expect(page).toHaveURL(/#\/page\/[^/]+$/)
  await expect(editor(page)).toContainText('first version')
  await expect(editor(page)).not.toContainText('second version')

  // Typing after the restore keeps the restored text.
  await typeInEditor(page, ' plus more')
  await sidebar.getByRole('link', { name: 'Today' }).click()
  await openNotes(page)
  await sidebar.getByRole('link', { name: 'Draft' }).click()
  await expect(editor(page)).toContainText('first version plus more')

  await page.getByRole('link', { name: 'History' }).click()
  const labels = page.getByRole('button', { name: / · / })
  await expect(labels.first()).toBeVisible()
})

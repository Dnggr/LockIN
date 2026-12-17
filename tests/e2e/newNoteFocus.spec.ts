import { expect, test } from '@playwright/test'
import { createUser, editor, openDevice } from './helpers'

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

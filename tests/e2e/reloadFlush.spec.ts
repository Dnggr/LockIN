import { expect, test } from '@playwright/test'
import { createUser, editor, openDevice } from './helpers'

test('reloading right after typing a title or body keeps what was typed', async ({ browser }) => {
  const ctx = await browser.newContext()
  const page = await openDevice(ctx, await createUser('reload'), 'A')
  const title = page.getByRole('textbox', { name: 'Title', exact: true })
  await page.getByRole('button', { name: 'New page' }).click()
  await expect(title).toBeFocused()
  await page.keyboard.type('Typed just before a reload')
  await page.keyboard.press('Enter')
  await page.keyboard.type('and a body line')
  await expect(editor(page)).toContainText('and a body line')
  // Well inside the 2 s autosave delay.
  await page.reload()
  await expect(page.getByLabel('Sidebar').getByRole('link', { name: 'Typed just before a reload' })).toBeVisible()
  await page.getByLabel('Sidebar').getByRole('link', { name: 'Typed just before a reload' }).click()
  await expect(editor(page)).toContainText('and a body line')
})

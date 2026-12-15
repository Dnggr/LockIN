import { expect, test } from '@playwright/test'
import { createUser, editor, newPage, openDevice, serverGet, typeInEditor } from './helpers'

test('Make task links a note line; ticking it in the note marks the task done', async ({ browser }) => {
  const ctx = await browser.newContext()
  const user = await createUser('mt')
  const page = await openDevice(ctx, user, 'A')
  await newPage(page)
  await typeInEditor(page, 'Send email')

  await page.getByRole('button', { name: 'Make task' }).click()
  const link = editor(page).getByRole('link', { name: '→ Task' }).first()
  await expect(link).toBeVisible()
  await expect(page.getByRole('button', { name: 'Make task' })).toBeDisabled()

  // The shortcut on a second line.
  await page.keyboard.press('Enter')
  await page.keyboard.press('Shift+Tab') // leave the task list
  await page.keyboard.type('Call Bob')
  await page.keyboard.press('Control+Shift+T')
  await expect(editor(page).getByRole('link', { name: '→ Task' })).toHaveCount(2)

  const box = editor(page).getByRole('checkbox').first()
  await box.click()
  await expect(box).toBeChecked()

  await link.click()
  await expect(page).toHaveURL(/#\/tasks\/[^/?]+/)
  const taskId = /#\/tasks\/([^/?]+)/.exec(page.url())![1]
  const status = async () => {
    const { body } = await serverGet(`users/${user.uid}/tasks/${taskId}`)
    return (body as { fields?: { status?: { stringValue?: string } } }).fields?.status?.stringValue
  }
  await expect.poll(status).toBe('done')
  await expect(page.getByRole('complementary', { name: 'Task editor' }).getByLabel('Title')).toHaveValue('Send email')
})

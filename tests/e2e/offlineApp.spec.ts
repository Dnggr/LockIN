import { expect, test } from '@playwright/test'
import { openNotes } from './helpers'

test('the web app itself opens with no internet, every screen included', async ({ browser }) => {
  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  await page.goto('/')
  await page.evaluate(() => localStorage.setItem('lockin.e2e.sw', '1'))
  await page.reload()
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
  await page.getByRole('button', { name: 'Use without an account' }).click()
  await openNotes(page)

  await ctx.setOffline(true)
  const fresh = await ctx.newPage()
  await page.close()
  await fresh.goto('/#/tasks')
  await expect(fresh.getByPlaceholder('Add a task')).toBeVisible()
  await openNotes(fresh)
  await fresh.getByRole('button', { name: 'New page' }).click()
  await fresh.locator('.ProseMirror').click()
  await fresh.keyboard.type('hello')
  // A phone has no Ctrl+Z.
  await fresh.getByRole('button', { name: 'Undo' }).click()
  await expect(fresh.locator('.ProseMirror')).toHaveText('')
  await fresh.getByRole('button', { name: 'Redo' }).click()
  await expect(fresh.locator('.ProseMirror')).toHaveText('hello')
  await ctx.close()
})

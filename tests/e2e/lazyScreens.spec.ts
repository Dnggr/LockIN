import { expect, test } from '@playwright/test'
import { createUser, editor, newPage, openDevice, openNotes, typeInEditor } from './helpers'

const SCREEN_FILES = /\/assets\/(noteScreens|noteExtensions|pageScreens)-[^/]*\.js/

test('moments after the start every screen opens with no file left to fetch', async ({ browser }) => {
  const ctx = await browser.newContext()
  const loaded: string[] = []
  ctx.on('requestfinished', (r) => { const m = SCREEN_FILES.exec(r.url()); if (m) loaded.push(m[1]) })
  const page = await openDevice(ctx, await createUser('lazy'), 'A')
  // Nothing was opened: they come by themselves.
  await expect.poll(() => new Set(loaded).size).toBe(3)
  await page.waitForTimeout(500)
  await ctx.route(/\/assets\//, (r) => r.abort())

  const sidebar = page.getByLabel('Sidebar')
  await newPage(page)
  await typeInEditor(page, 'Typed without the files')
  await expect(editor(page)).toContainText('Typed without the files')
  for (const name of ['Tasks', 'Calendar', 'Focus', 'Health', 'Motivation', 'Weekly review', 'Stats', 'Templates', 'Trash', 'Settings']) {
    await sidebar.getByRole('link', { name, exact: true }).click()
    await expect(page.locator('main h1, main h2').first()).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
  }
  await ctx.close()
})

test('a screen that cannot be loaded says so, keeps the app usable, and loads on Try again', async ({ browser }) => {
  const ctx = await browser.newContext()
  await ctx.route(SCREEN_FILES, (r) => r.abort())
  const page = await openDevice(ctx, await createUser('lazyfail'), 'A')
  const sidebar = page.getByLabel('Sidebar')
  await sidebar.getByRole('link', { name: 'Tasks' }).click()
  await expect(page.getByRole('alert')).toContainText('could not be loaded')
  await sidebar.getByRole('link', { name: 'Today' }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)

  await openNotes(page)
  await page.getByRole('button', { name: 'New page' }).click()
  await expect(page.getByRole('alert')).toContainText('could not be loaded')
  await ctx.unroute(SCREEN_FILES)
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toBeVisible()
  await typeInEditor(page, 'Back again')
  await expect(editor(page)).toContainText('Back again')
  await sidebar.getByRole('link', { name: 'Tasks' }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Tasks' })).toBeVisible()
  await ctx.close()
})

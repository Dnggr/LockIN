import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { badge, createUser, editor, goOffline, goOnline, newPage, openDevice, serverGet, typeInEditor } from './helpers'

const sidebar = (page: Page) => page.getByLabel('Sidebar')
const settings = async (page: Page) => {
  await page.goto('/#/settings')
  await expect(page.getByRole('button', { name: 'Export my data' })).toBeVisible()
}
const choose = (page: Page, files: Parameters<ReturnType<Page['getByLabel']>['setInputFiles']>[0]) =>
  page.getByLabel('Files to import').setInputFiles(files)

test('a backup from one account restores into another, and a second time adds nothing', async ({ browser }) => {
  const [ctxA, ctxB] = [await browser.newContext(), await browser.newContext()]
  const a = await openDevice(ctxA, await createUser('imp-a'), 'A')
  await newPage(a)
  await a.getByRole('textbox', { name: 'Title', exact: true }).fill('Trip to Cebu')
  await typeInEditor(a, 'Pack the bags')
  await expect(badge(a)).toHaveText('Synced')
  await settings(a)
  const download = a.waitForEvent('download')
  await a.getByRole('button', { name: 'Export my data' }).click()
  const zip = { name: 'lockin-export.zip', mimeType: 'application/zip', buffer: await readFile(await (await download).path()) }

  const userB = await createUser('imp-b')
  const b = await openDevice(ctxB, userB, 'B')
  await settings(b)
  await choose(b, zip)
  await expect(b.getByRole('heading', { name: 'Restore this backup?' })).toBeFocused()
  await b.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(b.getByText(/^Added 1 note/)).toBeVisible()
  await sidebar(b).getByText('Trip to Cebu').click()
  await expect(editor(b)).toContainText('Pack the bags')

  await settings(b)
  await choose(b, zip)
  await b.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(b.getByText('Everything in this backup is already here.')).toBeVisible()
  await expect(sidebar(b).getByText('Trip to Cebu')).toHaveCount(1)
  await ctxA.close()
  await ctxB.close()
})

test('Markdown files come in offline, open, link to each other, and sync later', async ({ browser }) => {
  const ctx = await browser.newContext()
  const user = await createUser('imp-md')
  const page = await openDevice(ctx, user, 'M')
  // The import code loads on first use: once while online, as an installed app always has it.
  await settings(page)
  await choose(page, { name: 'bad.zip', mimeType: 'application/zip', buffer: Buffer.from('nope') })
  await expect(page.getByRole('alert')).toContainText('could not read this file')
  await goOffline(ctx)
  await choose(page, [
    { name: 'Plan.md', mimeType: '', buffer: Buffer.from('# Plan\n\n- [x] tickets\n- [ ] hotel\n\nSee [[Budget]]') },
    { name: 'Budget.md', mimeType: '', buffer: Buffer.from('**Total** 100') },
  ])
  await page.getByRole('button', { name: 'Add notes' }).click()
  await expect(page.getByText(/^Added 2 notes\./)).toBeVisible()
  await page.getByRole('link', { name: 'Open', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(/^Imported \d{4}-\d\d-\d\d$/)
  const id = /#\/page\/([^/?#]+)/.exec(page.url())![1]
  const expand = sidebar(page).getByRole('button', { name: /expand/i })
  if (await expand.count()) await expand.first().click()
  await sidebar(page).getByText('Plan', { exact: true }).click()
  await expect(editor(page).getByRole('checkbox')).toHaveCount(2)
  await expect(editor(page).getByRole('checkbox').first()).toBeChecked()
  await editor(page).getByText('Budget').click()
  await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue('Budget')
  await expect(editor(page).locator('strong')).toHaveText('Total')
  await goOnline(ctx)
  await expect(badge(page)).toHaveText('Synced')
  expect((await serverGet(`users/${user.uid}/pages/${id}`)).status).toBe(200)
  await ctx.close()
})

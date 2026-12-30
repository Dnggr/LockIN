import { readFile } from 'node:fs/promises'
import { strToU8, zipSync } from 'fflate'
import { expect, test, type Page } from '@playwright/test'
import { badge, createUser, editor, goOffline, goOnline, newPage, openDevice, openNotes, serverGet, typeInEditor } from './helpers'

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
  await openNotes(b)
  await sidebar(b).getByText('Trip to Cebu').click()
  await expect(editor(b)).toContainText('Pack the bags')

  await settings(b)
  await choose(b, zip)
  await b.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(b.getByText('Everything in this backup is already here.')).toBeVisible()
  await openNotes(b)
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

test('pictures in a zip of Markdown notes become pictures in the notes', async ({ browser }) => {
  const ctx = await browser.newContext()
  const user = await createUser('imp-pic')
  const page = await openDevice(ctx, user, 'P')
  await settings(page)
  const png = await page.evaluate(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 40, height: 20 })
    c.getContext('2d')!.fillRect(0, 0, 40, 20)
    return c.toDataURL('image/png').split(',')[1]!
  })
  const buffer = Buffer.from(zipSync({
    'Vault/Trip/Day.md': strToU8('Before ![the map](img/map.png) after\n\n![[broken.png]]'),
    'Vault/Other.md': strToU8('![[map.png]]'),
    'Vault/Trip/img/map.png': new Uint8Array(Buffer.from(png, 'base64')),
    'Vault/broken.png': strToU8('not a picture'),
  }))
  await choose(page, { name: 'vault.zip', mimeType: 'application/zip', buffer })
  await expect(page.getByText('The pictures they show are added too.')).toBeVisible()
  await page.getByRole('button', { name: 'Add notes' }).click()
  await expect(page.getByText('Added 3 notes. 1 picture could not be read.')).toBeVisible()
  await expect(badge(page)).toHaveText('Synced')

  // On another device: both notes show the one stored picture.
  const other = await openDevice(await browser.newContext(), user, 'Q')
  const expand = sidebar(other).getByRole('button', { name: /expand/i })
  for (const note of ['Day', 'Other']) {
    await expect(sidebar(other).getByText(/^Imported/)).toBeVisible()
    while (!(await sidebar(other).getByText(note, { exact: true }).isVisible()) && (await expand.count())) await expand.first().click()
    await sidebar(other).getByText(note, { exact: true }).click()
    const img = editor(other).locator('img')
    await expect(img).toHaveCount(1)
    expect(await img.evaluate((el: HTMLImageElement) => el.decode().then(() => el.naturalWidth))).toBe(40)
    if (note === 'Day') {
      await expect(img).toHaveAttribute('alt', 'the map')
      await expect(editor(other)).toContainText('[broken.png]')
    }
  }
  await other.context().close()
  await ctx.close()
})

import { expect, test, type Page } from '@playwright/test'
import { unzipSync, strFromU8 } from 'fflate'
import { readFileSync } from 'node:fs'
import { createUser, editor, goOffline, newPage, openDevice, typeInEditor } from './helpers'

const title = (page: Page) => page.getByRole('textbox', { name: 'Title', exact: true })
const picture = (page: Page) => editor(page).locator('img')
/** Loaded for real, not only an element. */
const width = (page: Page) => picture(page).first().evaluate((el: HTMLImageElement) => el.decode().then(() => el.naturalWidth))

/** A 3000×1500 PNG made in the page: larger than what is stored. */
const png = (page: Page) =>
  page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 3000, height: 1500 })
    const g = c.getContext('2d')!
    g.fillStyle = 'teal'
    g.fillRect(0, 0, 3000, 1500)
    g.fillStyle = 'white'
    g.font = '300px sans-serif'
    g.fillText('Receipt', 200, 800)
    return c.toDataURL('image/png').split(',')[1]!
  }).then((s) => Buffer.from(s, 'base64'))

test('without an account: add, view, paste, keep after a reload, export, restore', async ({ browser }) => {
  const ctx = await browser.newContext()
  await ctx.addInitScript(() => {
    localStorage.setItem('lockin.mode', 'local')
    const n = new Date()
    localStorage.setItem('lockin.review.autoOpened', `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`)
  })
  const page = await ctx.newPage()
  await page.goto('/')
  await newPage(page)
  await title(page).fill('Trip')
  await typeInEditor(page, 'before')
  const file = { name: 'photo.png', mimeType: 'image/png', buffer: await png(page) }
  await page.getByLabel('Choose pictures').setInputFiles([file])
  await expect(picture(page)).toHaveCount(1)
  expect(await width(page)).toBe(1600)
  // The cursor is under it, on a line of its own.
  await page.keyboard.type('after')
  await expect(editor(page).locator('p')).toHaveText(['before', 'after'])

  await page.getByLabel('Choose pictures').setInputFiles([{ name: 'no.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') }])
  await expect(page.getByText('That picture could not be read')).toBeVisible()
  await expect(picture(page)).toHaveCount(1)

  await picture(page).click()
  await page.getByRole('button', { name: 'View', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Picture' }).getByRole('img')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Picture' })).toHaveCount(0)

  // Paste a screenshot.
  await editor(page).getByText('after').click()
  await editor(page).evaluate((el, b64) => {
    const data = new DataTransfer()
    data.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'shot.png', { type: 'image/png' }))
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, file.buffer.toString('base64'))
  await expect(picture(page)).toHaveCount(2)
  await picture(page).nth(1).click()
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(picture(page)).toHaveCount(1)

  await page.waitForTimeout(1500) // autosave
  await page.evaluate(() => window.__lockinTest!.commitLocal())
  await page.reload()
  await expect(picture(page)).toHaveCount(1)
  expect(await width(page)).toBe(1600)

  await page.goto('/#/settings')
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export my data' }).click()])
  const path = await download.path()
  const files = unzipSync(readFileSync(path))
  const link = /!\[Picture\]\(\.\.\/(images\/.+\.webp)\)/.exec(strFromU8(files['notes/Trip.md']!))
  expect(files[link![1]!]!.length).toBeGreaterThan(500)
  expect(strFromU8(files['data.json']!)).not.toContain('base64')

  // Everything deleted, then back from the file.
  await page.getByLabel('Type DELETE to confirm').fill('DELETE')
  await page.getByRole('button', { name: 'Delete everything', exact: true }).click()
  // The page starts again by itself, without an account as set above.
  await page.waitForEvent('load')
  await expect(page.getByRole('button', { name: 'New page' })).toBeVisible()
  await expect(page.getByLabel('Sidebar').getByText('Trip')).toHaveCount(0)
  await page.goto('/#/settings')
  await page.getByLabel('Files to import').setInputFiles({ name: 'export.zip', mimeType: 'application/zip', buffer: readFileSync(path) })
  await page.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(page.getByLabel('Sidebar').getByText('Trip')).toBeVisible()
  await page.getByLabel('Sidebar').getByText('Trip').click()
  await expect(picture(page)).toHaveCount(1)
  expect(await width(page)).toBe(1600)
  await ctx.close()
})

test('a picture reaches another device, and stays there offline', async ({ browser }) => {
  const user = await createUser('images')
  const ctxB = await browser.newContext()
  const a = await openDevice(await browser.newContext(), user, 'A')
  const b = await openDevice(ctxB, user, 'B')
  await newPage(a)
  await title(a).fill('Shared')
  await a.getByLabel('Choose pictures').setInputFiles([{ name: 'p.png', mimeType: 'image/png', buffer: await png(a) }])
  await expect(picture(a)).toHaveCount(1)
  await b.getByLabel('Sidebar').getByText('Shared').click({ timeout: 20_000 })
  await expect(picture(b)).toHaveCount(1, { timeout: 20_000 })
  expect(await width(b)).toBe(1600)

  await goOffline(ctxB)
  await b.goto('/#/tasks')
  await b.getByLabel('Sidebar').getByText('Shared').click()
  expect(await width(b)).toBe(1600)
})

test('a picture taken out of a note can be removed for good a month later, the others stay', async ({ browser }) => {
  const ctx = await browser.newContext()
  await ctx.addInitScript(() => localStorage.setItem('lockin.mode', 'local'))
  const page = await ctx.newPage()
  await page.goto('/')
  await newPage(page)
  await title(page).fill('Two')
  const buffer = await png(page)
  await page.getByLabel('Choose pictures').setInputFiles([{ name: 'a.png', mimeType: 'image/png', buffer }])
  await expect(picture(page)).toHaveCount(1)
  // Undone before it was ever saved in the history.
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(picture(page)).toHaveCount(0)
  await page.getByLabel('Choose pictures').setInputFiles([{ name: 'b.png', mimeType: 'image/png', buffer }])
  await expect(picture(page)).toHaveCount(1)
  await page.waitForTimeout(2500) // autosave

  const find = page.getByRole('button', { name: 'Find unused pictures' })
  await page.goto('/#/settings')
  await find.click()
  await expect(page.getByText('There are no unused pictures.')).toBeVisible()

  await page.clock.setFixedTime(Date.now() + 31 * 86_400_000)
  await find.click()
  await expect(page.getByRole('heading', { name: /^Remove 1 picture \(/ })).toBeVisible()
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(page.getByText('Removed 1 picture.')).toBeVisible()
  await find.click()
  await expect(page.getByText('There are no unused pictures.')).toBeVisible()

  await page.reload()
  await page.getByLabel('Sidebar').getByText('Two', { exact: true }).click()
  await expect(picture(page)).toHaveCount(1)
  expect(await width(page)).toBe(1600)
  await ctx.close()
})

import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { badge, createUser, editor, newPage, PASSWORD, serverGet, typeInEditor } from './helpers'

const LOCAL_LABEL = 'Saved on this device'
const title = (page: Page) => page.getByRole('textbox', { name: 'Title', exact: true })
const sidebar = (page: Page) => page.getByLabel('Sidebar')
const commit = (page: Page) => page.evaluate(() => window.__lockinTest!.commitLocal())
const localDbs = (page: Page) =>
  page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name ?? '').filter((n) => n.startsWith('firestore/lockin-local')))

/** Opens the app and starts without an account. Requests to anything but the app itself are recorded and refused. */
async function startLocal(ctx: BrowserContext, blocked: string[] = []): Promise<Page> {
  await ctx.route((url) => url.port !== '4173', (r) => {
    blocked.push(r.request().url())
    return r.abort()
  })
  const page = await ctx.newPage()
  page.on('pageerror', (err) => console.log('[local pageerror]', err.message))
  await page.goto('/')
  await page.evaluate(() => {
    const n = new Date()
    const p2 = (v: number) => String(v).padStart(2, '0')
    localStorage.setItem('lockin.review.autoOpened', `${n.getFullYear()}-${p2(n.getMonth() + 1)}-${p2(n.getDate())}`)
  })
  await page.getByRole('button', { name: 'Use without an account' }).click()
  await expect(page.getByRole('button', { name: 'New page' })).toBeVisible()
  return page
}

async function writeNote(page: Page, name: string, text: string): Promise<string> {
  const id = await newPage(page)
  await title(page).fill(name)
  await typeInEditor(page, text)
  await commit(page)
  return id
}

test('without an account: notes and tasks stay on the device, and nothing is sent', async ({ browser }) => {
  const ctx = await browser.newContext()
  const blocked: string[] = []
  const page = await startLocal(ctx, blocked)
  await writeNote(page, 'My plan', 'only here')
  await page.goto('/#/tasks')
  await page.getByPlaceholder('Add a task').fill('Buy rice today')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Buy rice')).toBeVisible()
  await expect(badge(page)).toHaveText(LOCAL_LABEL)
  await commit(page)

  await page.reload()
  await expect(page.getByText('Buy rice')).toBeVisible()
  await sidebar(page).getByText('My plan').click()
  await expect(editor(page)).toHaveText('only here')

  // A second tab shares the data, both ways.
  const other = await ctx.newPage()
  await other.goto('/')
  await expect(sidebar(other).getByText('My plan')).toBeVisible()
  await writeNote(other, 'From tab two', 'hi')
  await expect(sidebar(page).getByText('From tab two')).toBeVisible()
  expect(blocked).toEqual([])
  await ctx.close()
})

test('without an account: history, delete forever, export and restore work', async ({ browser }) => {
  const ctx = await browser.newContext()
  const page = await startLocal(ctx)
  await writeNote(page, 'Keep', 'version one')
  await page.goto('/#/settings')
  await expect(page.getByText('You have not exported yet.')).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export my data' }).click()
  const zip = await (await download).path()
  await expect(page.getByText(/^Last exported on /)).toBeVisible()

  await sidebar(page).getByText('Keep').click()
  await sidebar(page).getByText('Keep').click({ button: 'right' })
  await page.getByRole('menuitem', { name: /trash/i }).click()
  await page.goto('/#/trash')
  await page.getByRole('button', { name: 'Delete forever' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Delete forever' })).toHaveCount(0)

  await page.goto('/#/settings')
  await page.getByLabel('Files to import').setInputFiles({ name: 'x.zip', mimeType: 'application/zip', buffer: await (await import('node:fs/promises')).readFile(zip) })
  await page.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(page.getByText(/^Added 1 note/)).toBeVisible()
  await commit(page)
  await page.reload()
  await sidebar(page).getByText('Keep').click()
  await expect(editor(page)).toHaveText('version one')
  await ctx.close()
})

test('the local database is rewritten after many writes, and loses nothing', async ({ browser }) => {
  const ctx = await browser.newContext()
  const page = await startLocal(ctx)
  const id = await writeNote(page, 'Big', 'before')
  for (let i = 0; i < 5; i++) {
    await typeInEditor(page, ` ${i}`)
    await commit(page)
  }
  const [before] = await localDbs(page)
  await page.evaluate(() => localStorage.setItem('lockin.localWrites', '1500'))

  // Not while another window has it open.
  const other = await ctx.newPage()
  await other.goto(`/#/page/${id}`)
  await expect(editor(other)).toHaveText('before 0 1 2 3 4')
  expect(await localDbs(other)).toEqual([before])
  await other.close()

  await page.reload()
  await expect.poll(async () => (await localDbs(page).catch(() => [])).length).toBe(2)
  await expect(editor(page)).toHaveText('before 0 1 2 3 4')
  await expect(title(page)).toHaveValue('Big')
  expect(await page.evaluate(() => localStorage.getItem('lockin.localWrites'))).toBe('1')
  await typeInEditor(page, ' after')
  await commit(page)
  await page.reload()
  await expect(editor(page)).toHaveText('before 0 1 2 3 4 after')
  await ctx.close()
})

test('setting up sync later brings the notes into the account', async ({ browser }) => {
  const user = await createUser('mv')
  const ctx = await browser.newContext()
  const page = await startLocal(ctx)
  const id = await writeNote(page, 'Before login', 'came along')
  await ctx.unrouteAll()
  await page.goto('/#/settings')
  await page.getByRole('button', { name: 'Set up sync' }).click()
  await page.getByLabel('Email').fill(user.email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Log in' }).click()

  const banner = page.getByRole('region', { name: 'Data on this device' })
  await banner.getByRole('button', { name: 'Add them to my account' }).click()
  await expect(banner).toContainText('Everything from this device is in your account now.')
  await banner.getByRole('button', { name: 'Close' }).click()
  await sidebar(page).getByText('Before login').click()
  await expect(editor(page)).toHaveText('came along')
  expect((await serverGet(`users/${user.uid}/pages/${id}`)).status).toBe(200)
  await expect.poll(() => localDbs(page)).toEqual([])
  await page.reload()
  await expect(sidebar(page).getByText('Before login')).toBeVisible()
  await expect(banner).toHaveCount(0)
  await ctx.close()
})

test('delete everything leaves nothing on the device', async ({ browser }) => {
  const ctx = await browser.newContext()
  const page = await startLocal(ctx)
  await writeNote(page, 'Gone', 'x')
  await page.goto('/#/settings')
  await page.getByLabel('Type DELETE to confirm').fill('DELETE')
  await page.getByRole('button', { name: 'Delete everything' }).click()
  await expect(page.getByRole('button', { name: 'Use without an account' })).toBeVisible()
  expect(await localDbs(page)).toEqual([])
  await page.getByRole('button', { name: 'Use without an account' }).click()
  await expect(page.getByRole('button', { name: 'Create your first page' }).or(page.getByRole('button', { name: 'New page' })).first()).toBeVisible()
  await expect(sidebar(page).getByText('Gone')).toHaveCount(0)
  await ctx.close()
})

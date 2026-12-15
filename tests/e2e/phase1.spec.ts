import { expect, test, type Browser } from '@playwright/test'
import {
  badge,
  badgeLog,
  closeAndReopen,
  createUser,
  editor,
  goOffline,
  goOnline,
  newPage,
  OFFLINE_LABEL,
  openDevice,
  serverGet,
  typeInEditor,
  versionContents,
  type TestUser,
} from './helpers'

async function device(browser: Browser, user: TestUser, name: string) {
  const ctx = await browser.newContext()
  const page = await openDevice(ctx, user, name)
  return { ctx, page }
}

test('phase 1 check', async ({ browser }) => {
  const user = await createUser('p1')
  const a = await device(browser, user, 'A')
  const b = await device(browser, user, 'B')

  await goOffline(a.ctx)
  const id = await newPage(a.page)
  await typeInEditor(a.page, 'offline hello')
  await expect(badge(a.page)).toHaveText(OFFLINE_LABEL)

  await closeAndReopen(a.page)
  await expect(editor(a.page)).toHaveText('offline hello')
  await expect(badge(a.page)).toHaveText(OFFLINE_LABEL)

  // Really offline: the server has never seen the page.
  expect((await serverGet(`users/${user.uid}/pages/${id}`)).status).toBe(404)

  // B sits on the page before it exists for B; it must arrive without any click.
  await b.page.goto(`/#/page/${id}`)
  await goOnline(a.ctx)
  await expect(badge(a.page)).toHaveText('Synced')
  await expect(editor(b.page)).toHaveText('offline hello')
})

test('release test 1: 20 pages made offline reach the other device', async ({ browser }) => {
  const user = await createUser('r1')
  const a = await device(browser, user, 'A')
  const b = await device(browser, user, 'B')

  await goOffline(a.ctx)
  for (let i = 1; i <= 20; i++) {
    await newPage(a.page)
    await a.page.getByRole('textbox', { name: 'Title', exact: true }).fill(`Page ${i}`)
    await typeInEditor(a.page, `body ${i}`)
  }
  await closeAndReopen(a.page)
  const titles = (p: typeof a.page) => p.getByLabel('Sidebar').getByRole('link', { name: /^Page \d+$/ })
  await expect(titles(a.page)).toHaveCount(20)

  await goOnline(a.ctx)
  await expect(badge(a.page)).toHaveText('Synced')
  await expect(titles(b.page)).toHaveCount(20)
  await b.page.getByLabel('Sidebar').getByRole('link', { name: 'Page 20', exact: true }).click()
  await expect(editor(b.page)).toHaveText('body 20')
})

test('release test 2: concurrent offline edits both land in history', async ({ browser }) => {
  const user = await createUser('r2')
  const a = await device(browser, user, 'A')
  const b = await device(browser, user, 'B')

  const id = await newPage(a.page)
  await typeInEditor(a.page, 'base')
  await a.page.getByLabel('Sidebar').getByRole('link', { name: 'Settings' }).click()
  await expect(badge(a.page)).toHaveText('Synced')
  await b.page.goto(`/#/page/${id}`)
  await expect(editor(b.page)).toHaveText('base')

  await goOffline(a.ctx)
  await goOffline(b.ctx)
  await a.page.goto(`/#/page/${id}`)
  await typeInEditor(a.page, ' from A')
  await typeInEditor(b.page, ' from B')
  // Navigating away closes the note, which writes its history copy.
  await a.page.getByLabel('Sidebar').getByRole('link', { name: 'Settings' }).click()
  await b.page.getByLabel('Sidebar').getByRole('link', { name: 'Settings' }).click()
  await expect(badge(a.page)).toHaveText(OFFLINE_LABEL)
  await expect(badge(b.page)).toHaveText(OFFLINE_LABEL)

  await goOnline(a.ctx)
  await goOnline(b.ctx)
  await expect(badge(a.page)).toHaveText('Synced')
  await expect(badge(b.page)).toHaveText('Synced')
  await expect
    .poll(async () => {
      const all = await versionContents(user.uid, id)
      return [all.some((c) => c.includes('base from A')), all.some((c) => c.includes('base from B'))]
    })
    .toEqual([true, true])
})

test('release test 2, A stays on the note: its offline text survives B winning and A typing on', async ({ browser }) => {
  const user = await createUser('r2s')
  const a = await device(browser, user, 'A')
  const b = await device(browser, user, 'B')

  const id = await newPage(a.page)
  await typeInEditor(a.page, 'base')
  await expect(badge(a.page)).toHaveText('Synced')
  await b.page.goto(`/#/page/${id}`)
  await expect(editor(b.page)).toHaveText('base')

  await goOffline(a.ctx)
  await goOffline(b.ctx)
  await typeInEditor(a.page, ' from A')
  await typeInEditor(b.page, ' from B')
  // The badge only leaves Synced once the autosave has written: A is no longer dirty.
  await expect(badge(a.page)).toHaveText(OFFLINE_LABEL)
  await b.page.getByLabel('Sidebar').getByRole('link', { name: 'Settings' }).click()
  await expect(badge(b.page)).toHaveText(OFFLINE_LABEL)

  // A first, then B: B's write lands last and wins.
  await goOnline(a.ctx)
  await expect(badge(a.page)).toHaveText('Synced')
  await goOnline(b.ctx)
  await expect(badge(b.page)).toHaveText('Synced')
  await expect(editor(a.page)).toHaveText('base from B')

  await typeInEditor(a.page, ' then more')
  await a.page.getByLabel('Sidebar').getByRole('link', { name: 'Settings' }).click()
  await expect(badge(a.page)).toHaveText('Synced')
  await expect
    .poll(async () => {
      const all = await versionContents(user.uid, id)
      return [all.some((c) => c.includes('"base from A"')), all.some((c) => c.includes('"base from B"'))]
    })
    .toEqual([true, true])
})

test('release test 4: logout with unsent changes warns', async ({ browser }) => {
  const user = await createUser('r4')
  const a = await device(browser, user, 'A')

  await goOffline(a.ctx)
  await newPage(a.page)
  await typeInEditor(a.page, 'not sent')
  await a.page.getByLabel('Sidebar').getByRole('link', { name: 'Settings' }).click()
  await a.page.getByRole('button', { name: 'Log out' }).click()
  await expect(a.page.getByText('Not uploaded yet. Stay logged in or discard.')).toBeVisible()

  await a.page.getByRole('button', { name: 'Stay logged in' }).click()
  await expect(a.page.getByRole('dialog')).toHaveCount(0)
  await expect(a.page).toHaveURL(/#\/settings$/)
  await expect(a.page.getByRole('button', { name: 'Log out' })).toBeVisible()
  await expect(badge(a.page)).toHaveText(OFFLINE_LABEL)
})

test('restart with queued writes shows offline, never Synced, and warns on logout', async ({ browser }) => {
  const user = await createUser('rs')
  const a = await device(browser, user, 'A')

  await goOffline(a.ctx)
  await newPage(a.page)
  await typeInEditor(a.page, 'queued')
  await closeAndReopen(a.page)

  await expect(badge(a.page)).toHaveText(OFFLINE_LABEL)
  await expect(editor(a.page)).toHaveText('queued')
  expect(await badgeLog(a.page)).not.toContain('Synced')
  expect(await badgeLog(a.page)).toContain(OFFLINE_LABEL)

  // The writes came from the previous session; logging out must still warn.
  await a.page.getByLabel('Sidebar').getByRole('link', { name: 'Settings' }).click()
  await a.page.getByRole('button', { name: 'Log out' }).click()
  await expect(a.page.getByText('Not uploaded yet. Stay logged in or discard.')).toBeVisible()
})

import { expect, test } from '@playwright/test'
import { badge, closeAndReopen, createUser, goOffline, goOnline, openDevice, openNotes } from './helpers'

test('phase 5 check: OJT hours match the hand calculation offline, and a weekly review saves as a note', async ({ browser }) => {
  const ctx = await browser.newContext()
  const page = await openDevice(ctx, await createUser('p5'), 'A')
  const sidebar = page.getByLabel('Sidebar')
  await goOffline(ctx)

  await sidebar.getByRole('link', { name: 'Templates' }).click()
  await page.getByLabel('Target hours').fill('486')
  await page.getByRole('button', { name: 'Create log' }).click()

  const add = async (date: string, tin: string, tout: string, brk: string) => {
    await page.getByLabel('Date', { exact: true }).fill(date)
    await page.getByLabel('Time in').fill(tin)
    await page.getByLabel('Time out').fill(tout)
    await page.getByLabel('Break (min)').fill(brk)
    await page.getByRole('button', { name: 'Add entry' }).click()
  }
  // Hand calculation: 8 + 8.5 + 1 = 17.5 h; 486 - 17.5 = 468.5 h.
  await add('2026-12-14', '08:00', '17:00', '60')
  await add('2026-12-15', '08:00', '17:30', '60')
  await add('2026-12-15', '18:00', '19:00', '0')
  const total = page.getByText('Total', { exact: true }).locator('..')
  const remaining = page.getByText('Remaining', { exact: true }).locator('..')
  await expect(total).toContainText('17.50 h')
  await expect(remaining).toContainText('468.50 h')

  await closeAndReopen(page)
  await sidebar.getByRole('link', { name: 'Templates' }).click()
  await expect(page.getByText('Total', { exact: true }).locator('..')).toContainText('17.50 h')
  await expect(page.getByText('Remaining', { exact: true }).locator('..')).toContainText('468.50 h')

  await sidebar.getByRole('link', { name: 'Weekly review' }).click()
  await page.getByLabel('What went well?').fill('Logged my hours')
  await page.getByRole('button', { name: 'Save as note' }).click()
  await expect(page.getByText('Saved to Weekly reviews')).toBeVisible()
  await openNotes(page)
  await expect(sidebar.getByRole('link', { name: 'Weekly reviews' })).toBeVisible()
  await expect(sidebar.getByRole('link', { name: /^Weekly review — / })).toBeVisible()

  await goOnline(ctx)
  await expect(badge(page)).toHaveText('Synced')
})

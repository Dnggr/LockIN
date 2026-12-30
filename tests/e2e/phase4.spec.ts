import { expect, test } from '@playwright/test'
import { badge, closeAndReopen, createUser, goOffline, goOnline, OFFLINE_LABEL, openDevice, openNotes } from './helpers'

test('phase 4 check: a full day logged offline survives a reload, then syncs', async ({ browser }) => {
  const ctx = await browser.newContext()
  const page = await openDevice(ctx, await createUser('p4'), 'A')
  const sidebar = page.getByLabel('Sidebar')
  await goOffline(ctx)

  // A habit (every day, so scheduled today) and a goal, made offline too.
  await sidebar.getByRole('link', { name: 'Motivation' }).click()
  await page.getByLabel('Habit name').fill('Read')
  await page.getByRole('button', { name: 'Add habit' }).click()
  await page.getByLabel('Goal name').fill('Books')
  await page.getByLabel('Target').fill('5')
  await page.getByLabel('Unit').fill('books')
  await page.getByRole('button', { name: 'Add goal' }).click()
  // The Today goal list shows progress bars only; +1 is on the Motivation page.
  const goals = page.getByRole('region', { name: 'Goals' })
  await goals.getByRole('button', { name: '+1', exact: true }).click()

  await sidebar.getByRole('link', { name: 'Today' }).click()
  const health = page.getByRole('region', { name: 'Health' })
  const plus = health.getByRole('button', { name: 'Add a glass', exact: true })
  for (let i = 0; i < 3; i++) await plus.click()
  await expect(health).toContainText('3 / 8')
  await health.getByRole('button', { name: 'Good' }).click()
  // Controlled by the store, which the local write updates a moment later: click, then wait.
  await page.getByRole('checkbox', { name: 'Read today' }).click()
  await expect(page.getByRole('checkbox', { name: 'Read today' })).toBeChecked()
  await page.getByLabel('Quick note').fill('Call Ana')
  await page.getByLabel('Quick note').press('Enter')
  await expect(page.getByText('Added to Quick notes')).toBeVisible()

  await sidebar.getByRole('link', { name: 'Health' }).click()
  await page.getByLabel('Bedtime').fill('23:30')
  await page.getByLabel('Wake time').fill('07:00')
  await page.getByLabel('Type').fill('Walk')
  await page.getByLabel('Minutes').fill('30')
  await page.getByRole('button', { name: 'Add exercise' }).click()
  await expect(page.getByText('Walk, 30 min')).toBeVisible()

  await sidebar.getByRole('link', { name: 'Today' }).click()
  await closeAndReopen(page)

  const todayHealth = page.getByRole('region', { name: 'Health' })
  await expect(todayHealth).toContainText('3 / 8')
  await expect(todayHealth).toContainText('7.5 h')
  await expect(todayHealth.getByRole('button', { name: 'Good' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('checkbox', { name: 'Read today' })).toBeChecked()
  await expect(page.getByRole('region', { name: 'Goals' })).toContainText('1 / 5 books')
  await openNotes(page)
  await expect(sidebar.getByRole('link', { name: 'Quick notes' })).toBeVisible()
  await expect(sidebar.getByRole('link', { name: 'Call Ana' })).toBeVisible()
  await expect(badge(page)).toHaveText(OFFLINE_LABEL)

  await sidebar.getByRole('link', { name: 'Health' }).click()
  await expect(page.getByLabel('Bedtime')).toHaveValue('23:30')
  await expect(page.getByLabel('Wake time')).toHaveValue('07:00')
  await expect(page.getByText('7.5 h', { exact: true })).toBeVisible()
  await expect(page.getByText('Walk, 30 min')).toBeVisible()

  await goOnline(ctx)
  await expect(badge(page)).toHaveText('Synced')
})

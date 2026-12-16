import { expect, test } from '@playwright/test'
import { closeAndReopen, createUser, editor, goOffline, goOnline, newPage, openDevice, typeInEditor } from './helpers'

const dayStr = (offset: number) => {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

test('phase 2 check: ticking a linked task in the note is done in Tasks, and back', async ({ browser }) => {
  const page = await openDevice(await browser.newContext(), await createUser('p2a'), 'A')
  const noteUrl = (await newPage(page), page.url())
  await typeInEditor(page, 'Send report')
  await page.getByRole('button', { name: 'Make task' }).click()
  await expect(editor(page).getByRole('link', { name: '→ Task' })).toBeVisible()

  const box = editor(page).getByRole('checkbox')
  await box.click()
  await expect(box).toBeChecked()

  await page.goto('/#/tasks?tab=done')
  const row = page.getByRole('tabpanel', { name: 'Done' }).getByRole('listitem', { name: 'Send report' })
  await expect(row).toBeVisible()

  // The other way: untick in Tasks, the note's box (drawn from the task) shows unchecked.
  await row.getByRole('checkbox').click()
  await expect(page.getByRole('tabpanel', { name: 'Done' }).getByRole('listitem', { name: 'Send report' })).toHaveCount(0)
  await page.goto(noteUrl)
  await expect(editor(page).getByRole('checkbox')).not.toBeChecked()
})

test('phase 2 check: a dated task made offline survives a reload and reaches the other device', async ({ browser }) => {
  const user = await createUser('p2b')
  const ctxA = await browser.newContext()
  const a = await openDevice(ctxA, user, 'A')
  const b = await openDevice(await browser.newContext(), user, 'B')
  await b.goto('/#/tasks?tab=upcoming')

  await goOffline(ctxA)
  await a.goto(`/#/tasks/new?deadline=${dayStr(1)}`)
  await a.getByLabel('Title').fill('Offline task')
  await a.getByRole('button', { name: '60 min' }).click()
  await expect(a.getByLabel('Time limit (min)')).toHaveValue('45')
  await a.getByRole('button', { name: 'Save' }).click()
  await expect(a).toHaveURL(/#\/tasks\/(?!new)[^/?]+/)

  await closeAndReopen(a)
  await a.goto('/#/tasks?tab=upcoming')
  const rowA = a.getByRole('tabpanel', { name: 'Upcoming' }).getByRole('listitem', { name: 'Offline task' })
  await expect(rowA).toBeVisible()
  await expect(rowA).toContainText('60 → 45 min')
  // Nothing has reached the other device yet.
  await expect(b.getByRole('listitem', { name: 'Offline task' })).toHaveCount(0)

  await goOnline(ctxA)
  await expect(b.getByRole('tabpanel', { name: 'Upcoming' }).getByRole('listitem', { name: 'Offline task' })).toContainText('60 → 45 min')
})

test('typing a deadline digit by digit keeps every digit and saves only the full date', async ({ browser }) => {
  const page = await openDevice(await browser.newContext(), await createUser('p2c'), 'A')
  await page.goto('/#/tasks?tab=nodate')
  await page.getByLabel('Add a task').fill('Typed date')
  await page.getByLabel('Add a task').press('Enter')
  await page.getByRole('tabpanel', { name: 'No date' }).getByRole('link', { name: 'Typed date' }).click()
  await page.getByRole('button', { name: '25 min' }).click()

  const day = dayStr(10)
  const [y, m, d] = day.split('-')
  const input = page.getByLabel('Deadline')
  await input.focus()
  await input.pressSequentially(`${m}${d}${y}`, { delay: 50 })
  await expect(input).toHaveValue(day)
  await input.blur()
  await expect(page.getByText('Enter a full date.')).toHaveCount(0)
  await page.getByRole('button', { name: 'Close' }).click()
  await page.goto('/#/tasks?tab=upcoming')
  await expect(page.getByRole('tabpanel', { name: 'Upcoming' }).getByRole('listitem', { name: 'Typed date' })).toBeVisible()
})

test('quick add reads a date from the title and files the task under Upcoming', async ({ browser }) => {
  const page = await openDevice(await browser.newContext(), await createUser('p7qa'), 'A')
  await page.goto('/#/tasks?tab=nodate')
  const box = page.getByLabel('Add a task')
  await box.fill('Pay rent in 3 days')
  await expect(page.getByLabel('Detected date')).toBeVisible()
  await box.press('Enter')
  await expect(page.locator('.fx-toast', { hasText: 'Added to Upcoming' })).toBeVisible()
  await page.getByRole('tab', { name: /Upcoming/ }).click()
  await expect(page.getByRole('tabpanel', { name: 'Upcoming' }).getByRole('listitem', { name: 'Pay rent' })).toBeVisible()
})

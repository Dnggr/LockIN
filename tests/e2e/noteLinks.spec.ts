import { expect, test } from '@playwright/test'
import { createUser, editor, newPage, openDevice } from './helpers'

test('[[ links, backlinks and pins', async ({ browser }) => {
  const ctx = await browser.newContext()
  const page = await openDevice(ctx, await createUser('links'), 'A')
  const title = page.getByRole('textbox', { name: 'Title', exact: true })
  const sidebar = page.getByLabel('Sidebar')

  await newPage(page)
  await title.fill('Garden plans')
  await newPage(page)
  await title.fill('Trip')
  await newPage(page)
  await title.fill('Host note')
  await title.press('Enter')

  // Typing [[ opens the list; the note itself is not offered.
  await page.keyboard.type('see [[')
  const list = page.getByRole('listbox', { name: 'Link to a note' })
  await expect(list).toBeVisible()
  await expect(list.getByRole('option')).toHaveCount(2)
  await expect(list.getByRole('option', { name: 'Host note' })).toHaveCount(0)
  await page.keyboard.type('gar')
  await expect(list.getByRole('option')).toHaveCount(1)
  // Esc cancels and leaves the typed text.
  await page.keyboard.press('Escape')
  await expect(list).toBeHidden()
  await expect(editor(page)).toContainText('see [[gar')
  for (let i = 0; i < 5; i++) await page.keyboard.press('Backspace')
  await page.keyboard.type('[[')
  await expect(list.getByRole('option')).toHaveCount(2)
  // Down then Enter picks the second row.
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(list).toBeHidden()
  const links = editor(page).locator('[data-note-link-anchor]')
  await expect(links).toHaveCount(1)
  // Mouse click picks too.
  await page.keyboard.type(' and [[')
  await list.getByRole('option', { name: /Garden plans|Trip/ }).first().click()
  await expect(links).toHaveCount(2)

  // Right after a word or a bracket it triggers; inside inline code it does not.
  await page.keyboard.press('Enter')
  await page.keyboard.type('word[[')
  await expect(list).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Control+e') // code mark on for what follows
  await page.keyboard.type('[[')
  await expect(list).toBeHidden()

  // [[ inside a code block does nothing.
  await page.keyboard.press('Enter')
  await page.keyboard.type('```')
  await page.keyboard.type('[[')
  await expect(list).toBeHidden()

  // Clicking a link opens that note; it lists this one under Linked from.
  await page.waitForTimeout(2500)
  const name = (await links.first().textContent())!
  await links.first().click()
  await expect(title).toHaveValue(name)
  await expect(page.getByRole('heading', { name: 'Linked from' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Linked from' }).getByRole('link', { name: 'Host note' })).toBeVisible()

  // Renaming the target changes the link text in the host.
  await title.fill('Renamed target')
  await page.waitForTimeout(2500)
  await sidebar.getByRole('link', { name: 'Host note' }).click()
  await expect(links.filter({ hasText: 'Renamed target' })).toHaveCount(1)

  // Pins.
  await sidebar.getByRole('button', { name: 'More actions for Host note' }).click({ force: true })
  await page.getByRole('menuitem', { name: 'Pin to top' }).click()
  await expect(sidebar.getByRole('list', { name: 'Pinned notes' }).getByRole('link', { name: 'Host note' })).toBeVisible()
  await sidebar.getByRole('button', { name: 'Unpin Host note' }).click({ force: true })
  await expect(sidebar.getByText('Pinned')).toHaveCount(0)
})

test('[[ with no match offers to create the note, and the tree shows the title as it is typed', async ({ browser }) => {
  const ctx = await browser.newContext()
  const page = await openDevice(ctx, await createUser('linkcreate'), 'A')
  const title = page.getByRole('textbox', { name: 'Title', exact: true })
  const sidebar = page.getByLabel('Sidebar')

  await newPage(page)
  await title.fill('Host')
  // The tree follows the field at once, not after the 2 s autosave.
  await expect(sidebar.getByRole('link', { name: 'Host' })).toBeVisible({ timeout: 1000 })
  await title.press('Enter')
  await page.keyboard.type('see [[Brand new idea')
  const list = page.getByRole('listbox', { name: 'Link to a note' })
  await expect(list.getByRole('option')).toHaveText(['Create “Brand new idea”'])
  await page.keyboard.press('Enter')
  await expect(editor(page).locator('[data-note-link-anchor]')).toHaveCount(1)
  await expect(sidebar.getByRole('link', { name: 'Brand new idea' })).toBeVisible()
})

test('a note that ends in a stray [[ opens without the link list, which comes back when writing', async ({ browser }) => {
  const page = await openDevice(await browser.newContext(), await createUser('stray'), 'A')
  await newPage(page)
  await editor(page).click()
  await page.keyboard.type('ends in [[')
  const list = page.getByRole('listbox', { name: 'Link to a note' })
  await expect(editor(page)).toContainText('ends in [[')
  await page.waitForTimeout(2500) // autosave
  await page.reload()
  await expect(editor(page)).toContainText('ends in [[')
  await page.waitForTimeout(500)
  await expect(list).toHaveCount(0)
  await editor(page).click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('new idea')
  await expect(list).toBeVisible()
})

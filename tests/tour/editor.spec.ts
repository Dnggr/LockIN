import { test } from '@playwright/test'
import { createUser, newPage, openDevice } from '../e2e/helpers'

test('editor shots', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await openDevice(ctx, await createUser('ed'), 'ed')
  await newPage(page)
  await page.screenshot({ path: 'tour-shots/ux/30-empty-note.png' })
  const t = page.getByRole('textbox', { name: 'Title', exact: true })
  await t.fill('Meeting notes')
  await t.press('Enter')
  for (const s of ['# Agenda', '- first item', 'second item', '', '[ ] a checkbox task', '', '1. one', 'two', '', '> a quote', '**bold** and `code` and a link https://example.com ', '## Smaller heading', 'Plain paragraph text that is long enough to wrap across the line on a phone screen.']) {
    if (s) await page.keyboard.type(s)
    await page.keyboard.press('Enter')
  }
  await page.waitForTimeout(3500)
  await page.screenshot({ path: 'tour-shots/ux/31-d-note.png' })
  await page.evaluate(() => localStorage.setItem('lockin.theme', 'light'))
  await page.reload(); await page.waitForTimeout(1500)
  await page.screenshot({ path: 'tour-shots/ux/32-l-note.png' })
  await page.evaluate(() => localStorage.setItem('lockin.theme', 'dark'))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload(); await page.waitForTimeout(1500)
  await page.screenshot({ path: 'tour-shots/ux/33-p-note.png' })
})

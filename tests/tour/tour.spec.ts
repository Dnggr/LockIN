import { expect, test, type Page } from '@playwright/test'
import { createUser, newPage, openDevice, typeInEditor } from '../e2e/helpers'

const OUT = 'tour-shots'
const ROUTES: Array<[string, string]> = [
  ['today', '/today'], ['notes', '/notes'], ['tasks', '/tasks'], ['calendar', '/calendar'], ['focus', '/focus'],
  ['health', '/health'], ['motivation', '/motivation'], ['review', '/review'], ['templates', '/templates'],
  ['trash', '/trash'], ['settings', '/settings'], ['more', '/more'],
]

async function shoot(page: Page, prefix: string) {
  for (const [name, path] of [...ROUTES, ...EXTRA]) {
    await page.goto(`/#${path}`)
    await page.waitForTimeout(600)
    // The main pane scrolls inside its own box: step through it.
    const steps = await page.evaluate(() => {
      const els = [...document.querySelectorAll('main, main *')] as HTMLElement[]
      const box = els.find((e) => e.scrollHeight > e.clientHeight + 4 && getComputedStyle(e).overflowY !== 'visible')
      if (!box) return 1
      box.setAttribute('data-tour-scroll', '')
      return Math.min(4, Math.ceil(box.scrollHeight / (box.clientHeight - 80)))
    })
    for (let i = 0; i < steps; i++) {
      if (i > 0) await page.evaluate((n) => {
        const box = document.querySelector('[data-tour-scroll]') as HTMLElement
        box.scrollTop = n * (box.clientHeight - 80)
      }, i)
      await page.waitForTimeout(150)
      await page.screenshot({ path: `${OUT}/${prefix}-${name}${i ? `-${i}` : ''}.png` })
    }
  }
  // Search dialog over Today
  await page.goto('/#/today')
  await page.waitForTimeout(400)
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Search notes').fill('onboard')
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${OUT}/${prefix}-search.png` })
  await page.getByPlaceholder('Search notes').fill('zzzz')
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${OUT}/${prefix}-search-empty.png` })
  await page.keyboard.press('Escape')
}

const EXTRA: Array<[string, string]> = []

test('tour', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await openDevice(ctx, await createUser('tour'), 'tour')
  const sidebar = page.getByLabel('Sidebar')

  // Notes
  await newPage(page)
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Internship plan')
  await typeInEditor(page, 'Goals for this month: finish the onboarding docs and ship the first ticket.')
  const planUrl = page.url()
  await newPage(page)
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Reading list')
  await typeInEditor(page, 'Deep Work, Atomic Habits')
  await page.screenshot({ path: `${OUT}/d-note.png`, fullPage: true })
  // Second edit of the plan so history has copies, then a page to trash
  await page.goto(planUrl)
  await typeInEditor(page, ' Also book the team lunch.')
  await newPage(page)
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Old draft')
  await typeInEditor(page, 'Scratch text')
  await page.goto(planUrl)
  await page.waitForTimeout(800)
  await page.getByLabel('Sidebar').getByRole('button', { name: 'More actions for Old draft' }).click({ force: true })
  await page.getByRole('menuitem', { name: 'Move to Trash' }).click()
  EXTRA.push(['history', `${new URL(planUrl).hash.slice(1)}/history`])

  // Tasks
  await sidebar.getByRole('link', { name: 'Tasks' }).click()
  for (const t of ['Submit DTR to supervisor', 'Review pull request', 'Buy groceries']) {
    await page.getByLabel('Add a task').fill(t)
    await page.getByLabel('Add a task').press('Enter')
  }

  // Health + motivation
  await sidebar.getByRole('link', { name: 'Motivation' }).click()
  await page.getByLabel('Habit name').fill('Read 20 pages')
  await page.getByRole('button', { name: 'Add habit' }).click()
  await page.getByLabel('Goal name').fill('Books this year')
  await page.getByLabel('Target').fill('12')
  await page.getByLabel('Unit').fill('books')
  await page.getByRole('button', { name: 'Add goal' }).click()
  await sidebar.getByRole('link', { name: 'Today' }).click()
  const health = page.getByRole('region', { name: 'Health' })
  for (let i = 0; i < 5; i++) await health.getByRole('button', { name: 'Add a glass', exact: true }).click()
  await health.getByRole('button', { name: 'Good' }).click()
  await sidebar.getByRole('link', { name: 'Health' }).click()
  await page.getByLabel('Bedtime').fill('23:30')
  await page.getByLabel('Wake time').fill('07:00')
  await page.getByLabel('Type').fill('Walk')
  await page.getByLabel('Minutes').fill('30')
  await page.getByRole('button', { name: 'Add exercise' }).click()

  // OJT
  await sidebar.getByRole('link', { name: 'Templates' }).click()
  await page.getByLabel('Target hours').fill('486')
  await page.getByRole('button', { name: 'Create log' }).click()
  for (const [d, a, b, br] of [['2026-12-14', '08:00', '17:00', '60'], ['2026-12-15', '08:00', '17:30', '60'], ['2026-12-16', '09:00', '18:00', '60']]) {
    await page.getByLabel('Date').fill(d)
    await page.getByLabel('Time in').fill(a)
    await page.getByLabel('Time out').fill(b)
    await page.getByLabel('Break (min)').fill(br)
    await page.getByLabel('What I did').fill('Worked on onboarding docs')
    await page.getByRole('button', { name: 'Add entry' }).click()
  }
  await expect(page.getByText('Total', { exact: true }).locator('..')).toContainText('h')

  // Review
  await sidebar.getByRole('link', { name: 'Weekly review' }).click()
  await page.getByLabel('What went well?').fill('Logged every OJT day')
  await page.getByRole('button', { name: 'Save as note' }).click()
  await expect(page.getByText('Saved to Weekly reviews')).toBeVisible()

  await shoot(page, 'd')
  await page.evaluate(() => localStorage.setItem('lockin.theme', 'light'))
  await page.reload()
  await expect(page.getByRole('button', { name: 'New page' })).toBeVisible()
  await shoot(page, 'l')
  await page.evaluate(() => localStorage.setItem('lockin.theme', 'dark'))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await page.waitForTimeout(1500)
  await shoot(page, 'p')
})

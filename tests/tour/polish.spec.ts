import { expect, test, type Page } from '@playwright/test'
import { createUser, openDevice } from '../e2e/helpers'

const OUT = 'tour-shots/polish'

test('polish 1.1.1 shots', async ({ browser }) => {
  test.setTimeout(180_000)
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await openDevice(ctx, await createUser('pol'), 'pol')
  await page.evaluate(() => { localStorage.setItem('lockin.motion', 'on'); localStorage.setItem('lockin.theme', 'dark') })
  await page.reload()
  const sidebar = page.getByLabel('Sidebar')

  // OJT log whose cumulative line reaches the target.
  await sidebar.getByRole('link', { name: 'Templates' }).click()
  await page.getByLabel('Target hours').fill('24')
  await page.getByRole('button', { name: 'Create log' }).click()
  const today = new Date()
  for (let i = 28; i >= 1; i = i === 28 ? 3 : i - 1) { // 28 days ago: a full day, so the line starts at the target
    const d = new Date(today.getTime() - i * 86_400_000)
    const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    await page.getByLabel('Date', { exact: true }).fill(ds)
    await page.getByLabel('Time in').fill(i === 28 ? '00:00' : '08:00')
    await page.getByLabel('Time out').fill(i === 28 ? '23:59' : '17:00')
    await page.getByLabel('Break (min)').fill('0')
    await page.getByLabel('What I did').fill('Work')
    await page.getByRole('button', { name: 'Add entry' }).click()
  }

  await page.setViewportSize({ width: 390, height: 844 })
  // Tasks for the ghost: a tall row (deadline + estimate) between plain ones.
  await page.goto('/#/tasks')
  for (const t of ['Plain one', 'Tall one with a title that is long enough to wrap onto more than a single line on a phone tomorrow 30m', 'Plain two']) {
    await page.getByLabel('Add a task').fill(t)
    await page.getByLabel('Add a task').press('Enter')
  }
  const tall = page.locator('input[aria-label^="Done: Tall"]')
  for (const tab of [/Today/, /Upcoming/, /No date/]) {
    await page.getByRole('tab', { name: tab }).click()
    if (await tall.count()) break
  }
  const rowOf = (name: string) => page.locator('li', { has: page.getByLabel(`Done: ${name}`) })
  const tallName = (await page.locator('input[aria-label^="Done: Tall"]').getAttribute('aria-label'))!.slice(6)
  const rowH = (await rowOf(tallName).boundingBox())!.height
  await page.getByLabel('Done: ' + tallName).click()
  await page.waitForTimeout(60)
  await page.screenshot({ path: `${OUT}/ghost-start-390.png` })
  // Button press easing survives a Tailwind transition utility.
  const press = await page.evaluate(() => {
    const b = document.createElement('button')
    b.className = 'transition-transform'
    document.body.append(b)
    const c = getComputedStyle(b)
    const r = [c.transitionTimingFunction, c.transitionDuration, c.transitionProperty]
    b.remove()
    return r
  })
  expect(press[0]).toBe('ease-out')
  expect(press[1]).toBe('0.12s')
  expect(press[2]).toContain('transform')
  // First frame of the ghost: its height is the row's.
  const ghostH = await page.evaluate(() => parseFloat((document.querySelector('[data-ghost]') as HTMLElement).style.getPropertyValue('--ghost-h')))
  expect(Math.abs(ghostH - rowH)).toBeLessThanOrEqual(1)
  // Switching tab right after ticking leaves no ghost behind.
  await page.getByRole('tab', { name: /No date/ }).click()
  await page.getByLabel('Done: Plain one').click()
  await page.getByRole('tab', { name: /Today/ }).click()
  expect(await page.locator('[data-ghost]').count()).toBe(0)

  for (const [theme, w, h] of [['dark', 1280, 800], ['light', 1280, 800], ['dark', 390, 844], ['light', 390, 844]] as const) {
    await page.evaluate((t) => localStorage.setItem('lockin.theme', t), theme)
    await page.setViewportSize({ width: w, height: h })
    await page.goto('/#/stats')
    await page.reload()
    await page.waitForTimeout(1200)
    await page.getByText('Target 24 h').first().scrollIntoViewIfNeeded()
    await shootCard(page, `${OUT}/stats-ojt-${theme}-${w}.png`)
  }
})

async function shootCard(page: Page, path: string) {
  const svg = page.locator('svg[role="img"]', { hasText: 'Target' }).first()
  await svg.scrollIntoViewIfNeeded()
  await svg.screenshot({ path })
}

import { expect, test } from '@playwright/test'
import { createUser, openDevice } from '../e2e/helpers'

const shot = (page: import('@playwright/test').Page, name: string) => page.screenshot({ path: `tour-shots/ux/${name}.png` })

test('focus sound shots and a real AudioContext', async ({ browser }) => {
  test.setTimeout(120_000)
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const errors: string[] = []
  await ctx.addInitScript(() => {
    const w = window as unknown as { AudioContext: typeof AudioContext; __ctxs: AudioContext[] }
    w.__ctxs = []
    const Orig = w.AudioContext
    w.AudioContext = class extends Orig {
      constructor(...a: ConstructorParameters<typeof AudioContext>) {
        super(...a)
        w.__ctxs.push(this)
      }
    }
  })
  const page = await openDevice(ctx, await createUser('snd'), 'snd')
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(String(e)))

  for (const theme of ['dark', 'light']) {
    await page.evaluate((t) => localStorage.setItem('lockin.theme', t), theme)
    await page.goto('/#/focus')
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Focus' })).toBeVisible()
    await expect(page.getByRole('combobox', { name: 'Sound' })).toBeVisible()
    await page.waitForTimeout(400)
    await shot(page, `D1-${theme[0]}-focus-controls-idle`)
  }

  await page.evaluate(() => localStorage.setItem('lockin.theme', 'dark'))
  await page.reload()
  await page.getByRole('combobox', { name: 'Sound' }).selectOption('rain')
  await page.getByRole('button', { name: 'Start Pomodoro' }).click()
  await expect(page.getByRole('region', { name: 'Focus timer' })).toBeVisible()
  await page.waitForTimeout(800)
  const state = await page.evaluate(() => (window as unknown as { __ctxs: AudioContext[] }).__ctxs.map((c) => c.state))
  console.log('AudioContext states after Start:', JSON.stringify(state))
  expect(state).toEqual(['running'])
  await shot(page, 'D2-d-focus-running-rain')
  await page.getByRole('button', { name: 'Mute sound' }).click()
  await expect(page.getByRole('button', { name: 'Unmute sound' })).toHaveAttribute('aria-pressed', 'true')
  await page.waitForTimeout(500)
  await shot(page, 'D3-d-focus-bar-muted')
  await page.getByRole('button', { name: 'Unmute sound' }).click()

  // Reload mid-focus: audio is suspended until a gesture.
  await page.reload()
  await expect(page.getByRole('region', { name: 'Focus timer' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Click to resume sound' })).toBeVisible()
  await page.waitForTimeout(500)
  await shot(page, 'D4-d-resume-sound')
  await page.getByRole('button', { name: 'Click to resume sound' }).click()
  await expect(page.getByRole('button', { name: 'Click to resume sound' })).toHaveCount(0)
  const after = await page.evaluate(() => (window as unknown as { __ctxs: AudioContext[] }).__ctxs.map((c) => c.state))
  console.log('AudioContext states after reload + resume click:', JSON.stringify(after))
  expect(after.at(-1)).toBe('running')

  await page.evaluate(() => localStorage.setItem('lockin.theme', 'light'))
  await page.reload()
  await page.waitForTimeout(500)
  await shot(page, 'D5-l-focus-running')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(400)
  await shot(page, 'D6-l-phone-focus')
  await page.evaluate(() => localStorage.setItem('lockin.theme', 'dark'))
  await page.reload()
  await page.waitForTimeout(500)
  await shot(page, 'D7-d-phone-focus')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)

  console.log('console errors:', JSON.stringify(errors))
  expect(errors.filter((e) => !/net::|favicon|offline|Failed to load resource/i.test(e))).toEqual([])
})

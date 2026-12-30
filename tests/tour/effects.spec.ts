import { expect, test, type Page } from '@playwright/test'
import { createUser, newPage, openDevice, openNotes } from '../e2e/helpers'

const anim = (page: Page, sel: string) =>
  page.locator(sel).first().evaluate((el) => getComputedStyle(el).animationName)
const noHScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth && (document.querySelector('main')!.scrollWidth <= document.querySelector('main')!.clientWidth))

async function setup(page: Page, motion: string, theme: string) {
  await page.evaluate(([m, t]) => { localStorage.setItem('lockin.motion', m); localStorage.setItem('lockin.theme', t) }, [motion, theme])
  await page.reload()
  await expect(page.locator('[aria-label="Sidebar"], [aria-label="Bottom bar"]').first()).toBeAttached()
}

test('effects shots', async ({ browser }) => {
  test.setTimeout(120_000)
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await openDevice(ctx, await createUser('fx'), 'fx')
  await newPage(page)
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Effects note')

  for (const theme of ['dark', 'light']) {
    await setup(page, 'on', theme)
    const t = theme[0]
    expect(await page.evaluate(() => document.documentElement.dataset.motion)).toBe('on')

    // Route fade: wrapper inside main, sidebar untouched.
    await page.getByLabel('Sidebar').getByRole('link', { name: 'Tasks' }).click()
    expect(await anim(page, 'main .fx-route')).toBe('fx-fade')
    // Opacity only: no transform, will-change or filter on the wrapper, during or after the fade.
    const props = () => page.locator('main .fx-route').first().evaluate((el) => { const c = getComputedStyle(el); return [c.transform, c.willChange, c.filter].join('|') })
    expect(await props()).toBe('none|auto|none')
    await page.waitForTimeout(250)
    expect(await props()).toBe('none|auto|none')
    expect(await page.locator('[aria-label="Sidebar"] .fx-route').count()).toBe(0)
    await page.getByLabel('Add a task').fill(`Pop ${t}`)
    await page.getByLabel('Add a task').press('Enter')
    await page.getByLabel('Add a task').fill(`Second ${t}`)
    await page.getByLabel('Add a task').press('Enter')
    await page.getByRole('tab', { name: /No date/ }).click()

    // Open task editor: panel slides in; switching task must not refade the Tasks page.
    await page.getByRole('link', { name: `Pop ${t}` }).first().click()
    await page.waitForTimeout(40)
    expect(await anim(page, 'aside[aria-label="Task editor"]')).toBe('fx-slide')
    await page.screenshot({ path: `tour-shots/ux/7a-${t}-panel-mid.png` })
    await page.waitForTimeout(400)
    await page.evaluate(() => document.querySelector('main .fx-route')!.setAttribute('data-probe', '1'))
    await page.getByRole('link', { name: `Second ${t}` }).first().click()
    await expect(page.locator('main .fx-route[data-probe="1"]')).toHaveCount(1)
    await page.screenshot({ path: `tour-shots/ux/7b-${t}-panel.png` })

    // Task completion: the row leaves the list at once (the pop is covered by a unit test).
    await page.getByLabel(`Done: Pop ${t}`).click()
    await page.waitForTimeout(90)
    await expect(page.locator('[data-ghost]')).toHaveCount(1)
    await page.screenshot({ path: `tour-shots/ux/7c-${t}-ghost-mid.png`, clip: { x: 256, y: 0, width: 600, height: 300 } })
    await page.waitForTimeout(400)
    await expect(page.locator('[data-ghost]')).toHaveCount(0)
    await expect(page.getByLabel(`Done: Pop ${t}`)).toHaveCount(0)
    await page.getByRole('tab', { name: /Done/ }).click()
    await expect(page.getByLabel(`Done: Pop ${t}`)).toBeChecked()
    await page.screenshot({ path: `tour-shots/ux/7d-${t}-done.png` })

    // Search dialog: scale-in plus backdrop fade.
    await page.keyboard.press('Control+k')
    await page.waitForTimeout(40)
    expect(await anim(page, '[role="dialog"][aria-label="Search"]')).toBe('fx-scale')
    expect(await anim(page, '.fx-backdrop')).toBe('fx-fade')
    await page.screenshot({ path: `tour-shots/ux/7e-${t}-search-mid.png` })
    await page.keyboard.press('Escape')

    // Page tree menu.
    await openNotes(page)
    await page.getByLabel('Sidebar').locator('a[href*="/page/"]').first().hover()
    await page.getByRole('button', { name: /^More actions for/ }).first().click()
    await page.waitForTimeout(40)
    expect(await anim(page, '[role="menu"]')).toBe('fx-menu')
    await page.screenshot({ path: `tour-shots/ux/7f-${t}-menu-mid.png` })
    await page.keyboard.press('Escape')
    await page.getByLabel('Sidebar').click({ position: { x: 5, y: 300 } })

    // Quick note toast + water counter.
    await page.getByLabel('Sidebar').getByRole('link', { name: 'Today' }).click()
    await page.getByRole('textbox', { name: 'Quick note', exact: true }).fill('hello')
    await page.getByRole('textbox', { name: 'Quick note', exact: true }).press('Enter')
    await expect(page.locator('.fx-toast', { hasText: 'Added to Quick notes' })).toBeVisible()
    await page.screenshot({ path: `tour-shots/ux/7g-${t}-today.png` })
    await page.getByLabel('Sidebar').getByRole('link', { name: 'Health' }).click()
    await page.getByLabel('Add a glass').click()
    expect(await anim(page, '.fx-bump')).toBe('fx-bump')
    await page.screenshot({ path: `tour-shots/ux/7h-${t}-health.png` })
  }

  // Settings switch.
  await page.getByLabel('Sidebar').getByRole('link', { name: 'Settings' }).click()
  await page.waitForTimeout(300)
  await page.screenshot({ path: 'tour-shots/ux/7i-settings.png' })
  await page.getByLabel('Animations').selectOption('off')
  await page.getByLabel('Sidebar').getByRole('link', { name: 'Tasks' }).click()
  expect(await anim(page, 'main .fx-route')).toBe('none')
  await page.getByLabel('Sidebar').getByRole('link', { name: 'Settings' }).click()
  await page.getByLabel('Animations').selectOption('reduced')
  await page.getByLabel('Sidebar').getByRole('link', { name: 'Tasks' }).click()
  expect(await anim(page, 'main .fx-route')).toBe('fx-fade')
  expect(await page.locator('main .fx-route').first().evaluate((el) => getComputedStyle(el).animationDuration)).toBe('0.12s')

  // Phone: no horizontal scroll or shift while effects run, panel and dialog included.
  await setup(page, 'on', 'dark')
  await page.setViewportSize({ width: 390, height: 844 })
  for (const path of ['/today', '/tasks', '/health', '/motivation', '/settings']) {
    await page.evaluate((p) => { location.hash = p }, path)
    for (const ms of [30, 80, 200]) {
      await page.waitForTimeout(ms)
      expect(await noHScroll(page), `${path} @${ms}`).toBe(true)
    }
  }
  await page.evaluate(() => { location.hash = '/tasks?tab=nodate' })
  await page.getByRole('link', { name: `Second l` }).first().click()
  for (const ms of [20, 60, 200]) {
    await page.waitForTimeout(ms)
    expect(await noHScroll(page), `panel @${ms}`).toBe(true)
  }
  await page.screenshot({ path: 'tour-shots/ux/7j-p-panel.png' })
  await page.goBack()
  await page.screenshot({ path: 'tour-shots/ux/7k-p-tasks.png' })
})

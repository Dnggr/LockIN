import { test } from '@playwright/test'

// The capture window is its own page (capture.html) with a stand-in for the Electron bridge.
for (const theme of ['dark', 'light'] as const) {
  test(`capture window ${theme}`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 520, height: 120 } })
    const page = await ctx.newPage()
    await page.addInitScript((t) => {
      localStorage.setItem('lockin.theme', t)
      ;(window as unknown as { capture: object }).capture = { submit: async () => ({ ok: true, where: 'task', label: 'Added to Tasks \u00b7 Thu, Dec 17' }), hide() {}, onShow() {} }
    }, theme)
    await page.goto('/capture.html')
    await page.getByLabel('Capture').fill('t Buy milk tomorrow')
    await page.screenshot({ path: `tour-shots/ux/90-${theme}-capture.png` })
    await page.getByLabel('Capture').press('Enter')
    await page.getByText('Added to Tasks · Thu, Dec 17').waitFor()
    await page.screenshot({ path: `tour-shots/ux/91-${theme}-capture-saved.png` })
    await ctx.close()
  })
}

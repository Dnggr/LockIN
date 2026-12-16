// Connects to the app started by check-linux-install.sh and checks it shows the login screen.
// Retries the connection for up to 20 minutes: the container first runs apt-get, which takes a while.
import { chromium } from '@playwright/test'

const URL = `http://127.0.0.1:${process.env.CDP_PORT ?? '9222'}`
const deadline = Date.now() + 1_200_000
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let browser = null
let lastError = null
while (!browser && Date.now() < deadline) {
  try {
    browser = await chromium.connectOverCDP(URL)
  } catch (e) {
    lastError = e
    await sleep(2000)
  }
}
if (!browser) {
  console.error(`FAIL: could not connect to ${URL}: ${lastError?.message ?? 'timed out'}`)
  process.exit(1)
}

// Connected: no more retries. Wait for the login screen.
while (Date.now() < deadline) {
  for (const ctx of browser.contexts()) {
    for (const page of ctx.pages()) {
      if (!page.url().startsWith('app://lockin/')) continue
      const text = await page.locator('body').innerText().catch(() => '')
      if (text.includes('Log in')) {
        console.log('PASS: clean install renders the login screen')
        await browser.close().catch(() => {})
        process.exit(0)
      }
    }
  }
  await sleep(1000)
}
console.error('FAIL: connected, but no app://lockin/ page showed "Log in"')
process.exit(1)

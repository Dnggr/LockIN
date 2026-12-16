// Connects to the app started by check-linux-install.sh and checks it shows the login screen.
// Retries for up to 20 minutes: the container first runs apt-get, which takes a while.
import { chromium } from '@playwright/test'

const URL = 'http://127.0.0.1:9222'
const deadline = Date.now() + 1_200_000
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function check() {
  const browser = await chromium.connectOverCDP(URL)
  try {
    while (Date.now() < deadline) {
      for (const ctx of browser.contexts()) {
        for (const page of ctx.pages()) {
          if (!page.url().startsWith('app://lockin/')) continue
          const text = await page.locator('body').innerText().catch(() => '')
          if (text.includes('Log in')) return
        }
      }
      await sleep(1000)
    }
    throw new Error('no app://lockin/ page showed "Log in" within 1200 s')
  } finally {
    await browser.close().catch(() => {})
  }
}

let last = null
while (Date.now() < deadline) {
  try {
    await check()
    console.log('PASS: clean install renders the login screen')
    process.exit(0)
  } catch (e) {
    last = e
    await sleep(2000)
  }
}
console.error(`FAIL: ${last?.message ?? 'timed out'}`)
process.exit(1)

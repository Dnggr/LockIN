// Connects to the app started by check-linux-install.sh and checks it starts without an account and keeps a note.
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

// Connected: no more retries.
const findPage = async () => {
  while (Date.now() < deadline) {
    const page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().startsWith('app://lockin/'))
    if (page) return page
    await sleep(500)
  }
  throw new Error('connected, but no app://lockin/ page')
}

const NOTE = 'Written by the install check'
try {
  const page = await findPage()
  page.setDefaultTimeout(60_000)
  page.on('pageerror', (e) => console.error('[page]', e.message))
  // "Start" in the public build, "Use without an account" with a Firebase project built in.
  await page.getByRole('button', { name: /^(Start|Use without an account)$/ }).click()
  await page.getByLabel('Sidebar').getByRole('link', { name: 'Notes', exact: true }).click()
  await page.getByRole('button', { name: 'New page' }).click()
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill(NOTE)
  await page.getByText('Saved on this device').first().waitFor()
  await sleep(3000) // autosave
  await page.reload()
  await page.getByLabel('Sidebar').getByText(NOTE).waitFor()
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  console.log('PASS: the installed app starts, saves a note and still has it after a reload')
  await browser.close().catch(() => {})
  process.exit(0)
} catch (e) {
  console.error(`FAIL: ${e.message}`)
  process.exit(1)
}

// On Windows: installs the published installer, writes a note, installs the new build over it while LockIN is still
// running, and checks the note is still there. Then uninstalls. It uses this user's real LockIN folders, so it only
// runs where CI is set. Needs `npm run dist:win` first.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium } from '@playwright/test'

if (process.platform !== 'win32' || !process.env.CI) throw new Error('Runs on a Windows CI machine only')
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const dir = join(process.env.LOCALAPPDATA, 'Programs', 'lockin')
const exe = join(dir, 'LockIN.exe')
const NOTE = 'Written before the update'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
mkdirSync('test-results', { recursive: true })

const install = (file) => {
  const r = spawnSync(resolve(file), ['/S'], { stdio: 'inherit', timeout: 180_000 })
  if (r.status !== 0 || !existsSync(exe)) throw new Error(`${file} did not install (exit ${r.status}, ${r.error?.message ?? 'no error'})`)
  console.log(`Installed ${file}: ${execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Item '${exe}').VersionInfo.ProductVersion`]).toString().trim()}`)
}

/** Starts the installed app and hands over its window. */
async function withApp(port, fn) {
  spawn(exe, [`--remote-debugging-port=${port}`], { detached: true, stdio: 'ignore' }).unref()
  let browser
  for (const end = Date.now() + 60_000; !browser; await sleep(1000)) {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch((e) => { if (Date.now() > end) throw e })
  }
  let page
  for (const end = Date.now() + 30_000; !page; await sleep(500)) {
    page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().startsWith('app://lockin/'))
    if (!page && Date.now() > end) throw new Error('no LockIN window')
  }
  page.setDefaultTimeout(30_000)
  try {
    await fn(page)
  } finally {
    await page.screenshot({ path: `test-results/windows-${port}.png` }).catch(() => {})
    await browser.close().catch(() => {})
  }
}

install('downloads/LockIN-Setup.exe')
await withApp(9333, async (page) => {
  await page.getByRole('button', { name: /^(Start|Use without an account)$/ }).click()
  // Versions before 1.7.0 show the notes list beside every page.
  const notes = page.getByLabel('Sidebar').getByRole('link', { name: 'Notes', exact: true })
  const add = page.getByRole('button', { name: 'New page' })
  await notes.or(add).first().waitFor()
  if (!(await add.isVisible())) await notes.click()
  await page.getByRole('button', { name: 'New page' }).click()
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill(NOTE)
  await page.getByLabel('Sidebar').getByText(NOTE).waitFor()
  await sleep(3000) // autosave
})

// Still running, as it usually is in the tray: the installer has to close it.
install(`release/LockIN-Setup-${version}-x64.exe`)
await withApp(9334, async (page) => {
  await page.getByLabel('Sidebar').getByRole('link', { name: 'Notes', exact: true }).click()
  await page.getByLabel('Sidebar').getByText(NOTE).waitFor()
  await page.goto('app://lockin/index.html#/settings')
  await page.getByText(`LockIN ${version}`, { exact: true }).waitFor()
})
const running = () => execFileSync('tasklist', ['/FI', 'IMAGENAME eq LockIN.exe', '/NH']).toString().includes('LockIN.exe')
spawnSync('taskkill', ['/F', '/T', '/IM', 'LockIN.exe'])
for (let i = 0; running() && i < 20; i++) await sleep(500)

spawnSync(join(dir, 'Uninstall LockIN.exe'), ['/S'], { stdio: 'inherit' })
for (let i = 0; existsSync(exe) && i < 60; i++) await sleep(1000) // it goes on in a copy of itself
if (existsSync(exe)) throw new Error('LockIN.exe is still there after uninstalling')
console.log('PASS: installs, keeps the note through an update, uninstalls')

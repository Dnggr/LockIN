// Drives the packaged Linux app without an account: a note, find (Ctrl+F), copy, the daily backup, and closing to the
// tray. APP is another program to check, such as the Windows one. Run `npm run dist:linux` first, then: npm run check:local (on a machine with no screen: xvfb-run -a npm run check:local)
import { _electron as electron } from 'playwright'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'

const home = mkdtempSync(join(tmpdir(), 'lockin-local-'))
const dir = join(home, 'data')
const app = await electron.launch({
  executablePath: process.env.APP ?? 'release/linux-unpacked/lockin',
  args: ['--no-sandbox', `--user-data-dir=${dir}`],
  env: { ...process.env, XDG_CONFIG_HOME: home, LOCKIN_NO_SHORTCUT: '1' },
})
const fail = (m) => { throw new Error(m) }
const until = async (what, fn, ms = 10_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 250))) if (await fn()) return
  fail(`timed out: ${what}`)
}
try {
  const win = await app.firstWindow()
  win.setDefaultTimeout(15_000)
  await win.getByRole('button', { name: /^(Start|Use without an account)$/ }).click()
  await win.getByLabel('Sidebar').getByRole('link', { name: 'Notes', exact: true }).click()
  await win.getByRole('button', { name: 'New page' }).click()
  await win.getByRole('textbox', { name: 'Title', exact: true }).fill('Shopping')
  await win.locator('.ProseMirror').click()
  await win.keyboard.type('Buy rice and more RICE')

  await win.keyboard.press('Control+f')
  await win.getByRole('textbox', { name: 'Find in this note' }).fill('rice')
  await win.getByText('1 of 2').or(win.getByText('2 of 2')).waitFor()
  await win.keyboard.press('Enter')
  if ((await win.locator('.find-hit').count()) !== 2) fail('find did not mark both matches')
  if (process.env.SHOT) await win.screenshot({ path: process.env.SHOT })
  await win.keyboard.press('Escape')
  if (await win.locator('.find-hit').count()) fail('Escape did not end the search')

  await win.getByRole('button', { name: 'Copy', exact: true }).click()
  await win.getByText('Note copied').waitFor()
  // Windows gives clipboard text its own line endings.
  const copied = (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(/\r\n/g, '\n')
  if (copied !== '# Shopping\n\nBuy rice and more RICE\n') fail(`copied: ${JSON.stringify(copied)}`)

  // The first copy is written half a minute after the start.
  const backups = join(dir, 'backups')
  await until('daily backup', () => existsSync(backups) && readdirSync(backups).some((f) => f.endsWith('.zip')), 45_000)
  const files = unzipSync(new Uint8Array(readFileSync(join(backups, readdirSync(backups).find((f) => f.endsWith('.zip'))))))
  if (!strFromU8(files['notes/Shopping.md'] ?? new Uint8Array()).includes('Buy rice')) fail(`backup holds ${Object.keys(files)}`)
  await win.goto('app://lockin/index.html#/settings')
  await win.getByText(/Last one:/).waitFor()

  // Closing: hidden, explained once, still running. Without a tray it would quit instead.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await until('close to tray', () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible() === false))
  await until('tray explained', () => existsSync(join(dir, 'tray-explained')))

  // Open again, as from the tray: a hidden window may draw nothing, and a click waits for a drawn frame.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].show())

  // Deleting everything takes the copies too.
  await win.getByLabel('Type DELETE to confirm').fill('DELETE')
  await win.getByRole('button', { name: 'Delete everything', exact: true }).click()
  await win.getByRole('button', { name: /^(Start|Use without an account)$/ }).waitFor()
  if (readdirSync(backups).length) fail('backups left after Delete everything')
  console.log('PASS: note, find, copy, daily backup, close to tray, delete everything')
} finally {
  await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {})
  await app.close().catch(() => {})
  rmSync(home, { recursive: true, force: true })
}

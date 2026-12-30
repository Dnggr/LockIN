// Drives the Electron app (built in e2e mode, against the emulators) through Settings → Export my data
// and checks the download really lands as a non-empty zip, then imports a Markdown file and that zip. Run via: npm run check:export
import { _electron as electron } from 'playwright'
import { mkdtempSync, statSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'

const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo'
const email = `export-${Date.now()}@example.com`
const password = 'password123'
const res = await fetch(AUTH, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) })
if (!res.ok) throw new Error(`signUp failed: ${res.status}`)

const home = mkdtempSync(join(tmpdir(), 'lockin-export-'))
const out = join(home, 'export.zip')
const app = await electron.launch({ args: ['.', '--no-sandbox'], env: { ...process.env, XDG_CONFIG_HOME: home, LOCKIN_NO_SHORTCUT: '1' } })
try {
  // Stand in for the user's choice in the save dialog: same code path, no dialog.
  await app.evaluate(({ session }, file) => {
    session.defaultSession.on('will-download', (_e, item) => {
      item.setSavePath(file)
      item.once('done', (_e2, state) => { globalThis.__exportState = state })
    })
  }, out)
  const win = await app.firstWindow()
  await win.getByLabel('Email').fill(email)
  await win.getByLabel('Password').fill(password)
  await win.getByRole('button', { name: 'Log in' }).click()
  await win.getByLabel('Sidebar').getByRole('link', { name: 'Notes', exact: true }).click()
  await win.getByRole('button', { name: 'New page' }).click()
  await win.getByRole('textbox', { name: 'Title', exact: true }).fill('Export me')
  // A note over 160 KB, so the export deflates it in fflate's worker.
  await win.locator('.ProseMirror').click()
  await win.keyboard.insertText('x'.repeat(210_000))
  await win.waitForTimeout(4000)
  await win.goto('app://lockin/index.html#/settings')
  await win.getByRole('button', { name: 'Export my data' }).click()
  let state
  for (let i = 0; i < 60 && !state; i++) {
    await win.waitForTimeout(500)
    state = await app.evaluate(() => globalThis.__exportState)
  }
  if (state !== 'completed') throw new Error(`download state: ${state ?? 'never fired'}`)
  const size = statSync(out).size
  const magic = readFileSync(out).subarray(0, 2).toString()
  if (size < 100 || magic !== 'PK') throw new Error(`bad zip: ${size} bytes, magic ${magic}`)
  const files = unzipSync(new Uint8Array(readFileSync(out)))
  const note = Object.entries(files).find(([name]) => name.endsWith('.md'))
  const len = note ? strFromU8(note[1]).length : 0
  if (len <= 200_000) throw new Error(`note markdown too short: ${len} chars in ${Object.keys(files).join(', ')}`)
  console.log(`PASS: export saved a ${size}-byte zip (note of ${len} chars) from the Electron app`)

  // Import, whose code the app loads only now, through app://.
  const choose = async (file, button, done) => {
    await win.getByLabel('Files to import').setInputFiles(file)
    await win.getByRole('button', { name: button, exact: true }).click()
    await win.getByText(done).waitFor({ timeout: 15_000 })
  }
  await choose({ name: 'Hello.md', mimeType: '', buffer: Buffer.from('**Hi**') }, 'Add note', 'Added 1 note.')
  await choose({ name: 'export.zip', mimeType: 'application/zip', buffer: readFileSync(out) }, 'Restore', 'Everything in this backup is already here.')
  console.log('PASS: import added a Markdown note and read the export back in the Electron app')
} finally {
  await app.close()
  rmSync(home, { recursive: true, force: true })
}

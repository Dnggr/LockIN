// Drives the built Electron app (e2e build, against the emulators) through the global quick-capture
// window: not signed in, then a task ("t Buy milk tomorrow") and a note, then quitting.
// Real global key events cannot be sent, so the shortcut's toggle is fired through an env-gated
// app event. Run via: npm run check:capture
import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo'
const email = `capture-${Date.now()}@example.com`
const password = 'password123'
const res = await fetch(AUTH, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) })
if (!res.ok) throw new Error(`signUp failed: ${res.status}`)

const home = mkdtempSync(join(tmpdir(), 'lockin-capture-'))
const app = await electron.launch({ args: ['.', '--no-sandbox'], env: { ...process.env, XDG_CONFIG_HOME: home, LOCKIN_NO_SHORTCUT: '1', LOCKIN_E2E_CAPTURE: '1' } })
const fail = (m) => { throw new Error(m) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const captureWindow = async () => {
  for (let i = 0; i < 40; i++) {
    const w = app.windows().find((p) => p.url().includes('capture.html'))
    if (w) return w
    await sleep(250)
  }
  return fail('capture window never appeared')
}
const toggle = () => app.evaluate(({ app: a }) => a.emit('lockin:toggle-capture'))
const isCaptureVisible = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.getTitle() === 'LockIN capture' && w.isVisible()))
// The main window can still be taking focus (its blur hides the capture box), so retry once or twice.
const open = async () => {
  for (let i = 0; i < 3; i++) {
    await toggle()
    await sleep(600)
    if (await isCaptureVisible()) return captureWindow()
  }
  return fail('window did not show on toggle: ' + (await app.evaluate(() => globalThis.log.join(','))))
}
const submit = async (cap, text) => {
  const box = cap.getByLabel('Capture')
  await box.fill(text)
  await box.press('Enter')
}
try {
  const win = await app.firstWindow()
  await app.evaluate(({ app: a }) => { globalThis.log = []; a.on('browser-window-created', (_e, w) => { if (w.getTitle() !== 'LockIN capture') return; for (const ev of ['show', 'hide', 'blur', 'focus']) w.on(ev, () => globalThis.log.push(ev + ' ' + Date.now() % 100000)) }) })
  await win.getByLabel('Email').waitFor()

  // 1. Not signed in.
  await toggle()
  let cap = await captureWindow()
  if (await cap.evaluate(() => typeof window.lockin) !== 'undefined') fail('capture window has the app bridge')
  if (await cap.evaluate(() => typeof window.capture?.submit) !== 'function') fail('capture window has no capture bridge')
  await cap.getByLabel('Capture').waitFor()
  await submit(cap, 'too early')
  await cap.getByText('Log in to LockIN first.').waitFor()
  if (!(await isCaptureVisible())) fail('window hid on an error')
  await cap.getByLabel('Capture').press('Escape')
  await sleep(300)
  if (await isCaptureVisible()) fail('Esc did not hide')

  // 2. Sign in, then a task.
  await win.getByLabel('Email').fill(email)
  await win.getByLabel('Password').fill(password)
  await win.getByRole('button', { name: 'Log in' }).click()
  await win.getByRole('link', { name: 'Tasks' }).first().waitFor()
  cap = await open()
  await submit(cap, 't Buy milk tomorrow')
  await cap.getByText(/^Added to Tasks · \w{3}, \w{3} \d+$/).waitFor()
  for (let i = 0; i < 30 && (await isCaptureVisible()); i++) await sleep(100)
  if (await isCaptureVisible()) fail('window did not hide after Saved')
  await win.evaluate(() => { location.hash = '#/tasks?tab=upcoming' })
  await win.getByText('Buy milk', { exact: true }).waitFor({ timeout: 10_000 })

  // 3. A note, twice: exactly one Quick notes root.
  for (const text of ['Remember the thing', 'Second thought']) {
    cap = await open()
    await submit(cap, text)
    await cap.getByText('Added to Quick notes').waitFor()
    for (let i = 0; i < 30 && (await isCaptureVisible()); i++) await sleep(100)
  }
  await win.evaluate(() => { location.hash = '#/today' })
  const roots = win.getByRole('link', { name: 'Quick notes', exact: true })
  await roots.first().waitFor({ timeout: 10_000 })
  if ((await roots.count()) !== 1) fail(`expected one Quick notes root, found ${await roots.count()}`)
  const expand = win.getByRole('button', { name: /Expand Quick notes|Quick notes.*expand/i })
  if (await expand.count()) await expand.first().click()
  for (const t of ['Remember the thing', 'Second thought']) await win.getByText(t, { exact: true }).first().waitFor({ timeout: 10_000 })

  // 4. Quitting is not blocked by the hidden capture window.
  const exited = new Promise((r) => app.process().once('exit', r))
  await app.evaluate(({ app: a }) => a.quit())
  const timeout = sleep(8000).then(() => 'timeout')
  if ((await Promise.race([exited, timeout])) === 'timeout') fail('app did not quit with the capture window around')
  console.log('PASS: capture window handles not-signed-in, a task, two notes (one root), Esc, and quit')
} finally {
  await app.close().catch(() => {})
  rmSync(home, { recursive: true, force: true })
}

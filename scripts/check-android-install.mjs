// On a running Android emulator: installs an APK, writes a note by touch, stops the app, starts it again and checks the
// note is still there. Usage: node scripts/check-android-install.mjs <file.apk> <name for the pictures> [old-webview]
// With old-webview it checks instead that LockIN says what to update.
// It removes LockIN and its notes first, so it refuses a real phone.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'

const [apk, label, mode] = process.argv.slice(2)
const adb = (...args) => execFileSync('adb', args, { maxBuffer: 64 << 20 })
const shell = (...args) => adb('shell', ...args).toString()
if (shell('getprop', 'ro.kernel.qemu').trim() !== '1' && !/emulator|sdk_gphone/.test(shell('getprop', 'ro.product.model') + shell('getprop', 'ro.product.name'))) {
  throw new Error('Not an emulator: this would delete the notes on it')
}
const PKG = 'com.lockin.app'
const NOTE = 'WrittenByTouch'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
mkdirSync('test-results', { recursive: true })
const shot = (name) => writeFileSync(`test-results/android-${label}-${name}.png`, adb('exec-out', 'screencap', '-p'))

/** What is on the screen: text or label, and the middle of it. */
function screen() {
  let xml = ''
  try {
    shell('uiautomator', 'dump', '/sdcard/ui.xml')
    xml = shell('cat', '/sdcard/ui.xml')
  } catch {
    return [] // The screen was still moving.
  }
  return [...xml.matchAll(/<node [^>]*>/g)].map(([n]) => {
    const get = (a) => new RegExp(` ${a}="([^"]*)"`).exec(n)?.[1] ?? ''
    const [x1, y1, x2, y2] = (get('bounds').match(/-?\d+/g) ?? []).map(Number)
    return { names: [get('text'), get('content-desc'), get('hint')], cls: get('class'), x: Math.round((x1 + x2) / 2), y: Math.round((y1 + y2) / 2), seen: x2 > x1 && y2 > y1 }
  })
}
async function find(name, ms = 60_000) {
  let last = []
  for (const end = Date.now() + ms; Date.now() < end; await sleep(1000)) {
    last = screen()
    const hit = last.find((n) => n.seen && n.names.some((t) => (typeof name === 'string' ? t === name : name.test(t))))
    if (hit) return hit
  }
  shot('failed')
  throw new Error(`"${name}" is not on the screen. There is: ${last.flatMap((n) => n.names).filter(Boolean).join(' | ')}`)
}
const tap = async (name) => {
  const { x, y } = await find(name)
  shell('input', 'tap', String(x), String(y))
}
const start = () => shell('am', 'start', '-W', '-n', `${PKG}/.MainActivity`)

try { adb('uninstall', PKG) } catch { /* not installed */ }
console.log(adb('install', apk).toString().trim())
adb('logcat', '-c')
start()
if (mode === 'old-webview') {
  await find('One update needed')
  await find('Update Android System WebView')
  shot('old-webview')
  console.log(`PASS: ${apk} says that the WebView is too old`)
  process.exit(0)
}
await tap(/^(Start|Use without an account)$/)
await tap('Notes')
await tap('Create your first page')
// The title of a new note has the focus. An empty one has no name on Android's side, so it is not looked for.
await find(/^Start writing/)
await sleep(1500)
shell('input', 'text', NOTE)
await find(NOTE)
await sleep(4000) // autosave
shot('written')
shell('am', 'force-stop', PKG)
start()
await tap('Notes')
await find(NOTE)
shot('reopened')
const crash = adb('logcat', '-d', '-b', 'crash').toString()
if (crash.includes(PKG)) throw new Error(`crashed:\n${crash.slice(0, 4000)}`)
console.log(`PASS: ${apk} starts, saves a note and still has it after a restart`)

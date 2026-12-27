// Quick capture on GNOME Wayland. The desktop portal (Electron's globalShortcut) asks "Add Keyboard Shortcuts" at
// every start there, so LockIN adds one of GNOME's own custom shortcuts instead; it runs `lockin --capture`.
// No Electron import, so it is unit-tested.
import { execFile } from 'node:child_process'

export const CAPTURE_FLAG = '--capture'
const LIST_SCHEMA = 'org.gnome.settings-daemon.plugins.media-keys'
const ITEM_SCHEMA = `${LIST_SCHEMA}.custom-keybinding`
export const SHORTCUT_PATH = '/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/lockin-capture/'
const ITEM = `${ITEM_SCHEMA}:${SHORTCUT_PATH}`
const BINDING = '<Control><Alt>space'

export type Gsettings = (...args: string[]) => Promise<string>

export const gsettings: Gsettings = (...args) =>
  new Promise((resolve, reject) => {
    execFile('gsettings', args, { timeout: 5000 }, (err, stdout) => (err ? reject(err) : resolve(stdout.trim())))
  })

export function isGnomeWayland(platform: string, env: NodeJS.ProcessEnv): boolean {
  return platform === 'linux' && env.XDG_SESSION_TYPE === 'wayland' && (env.XDG_CURRENT_DESKTOP ?? '').split(':').includes('GNOME')
}

/** The paths in gsettings' `['/a/', '/b/']` or `@as []`. Throws on anything else: a wrong guess would drop the user's own shortcuts. */
export function parsePaths(text: string): string[] {
  const list = text.trim().replace(/^@as\s*/, '')
  if (!/^\[\s*('[^'\\]*'(\s*,\s*'[^'\\]*')*)?\s*\]$/.test(list)) throw new Error(`Unexpected shortcut list: ${text}`)
  return [...list.matchAll(/'([^']*)'/g)].map((m) => m[1])
}

function formatPaths(paths: string[]): string {
  return paths.length ? `[${paths.map((p) => `'${p}'`).join(', ')}]` : '@as []'
}

/** A string as gsettings reads and prints it. */
function quote(s: string): string {
  return `'${s.replace(/[\\']/g, '\\$&')}'`
}

/** GNOME splits the command as a shell would. */
export function captureCommand(exec: string): string {
  return `'${exec.replace(/'/g, `'\\''`)}' ${CAPTURE_FLAG}`
}

async function readPaths(run: Gsettings): Promise<string[]> {
  return parsePaths(await run('get', LIST_SCHEMA, 'custom-keybindings'))
}

export async function hasGnomeShortcut(run: Gsettings): Promise<boolean> {
  return (await readPaths(run)).includes(SHORTCUT_PATH)
}

/** Adds the shortcut. One that is there keeps its keys, which the user may have changed in GNOME Settings. */
export async function addGnomeShortcut(run: Gsettings, exec: string): Promise<void> {
  const paths = await readPaths(run)
  const there = paths.includes(SHORTCUT_PATH)
  await run('set', ITEM, 'command', quote(captureCommand(exec)))
  if (there) return
  await run('set', ITEM, 'name', quote('LockIN quick capture'))
  await run('set', ITEM, 'binding', quote(BINDING))
  // Last, so GNOME never sees a half-written shortcut.
  await run('set', LIST_SCHEMA, 'custom-keybindings', formatPaths([...paths, SHORTCUT_PATH]))
}

export async function removeGnomeShortcut(run: Gsettings): Promise<void> {
  const paths = await readPaths(run)
  if (!paths.includes(SHORTCUT_PATH)) return
  await run('set', LIST_SCHEMA, 'custom-keybindings', formatPaths(paths.filter((p) => p !== SHORTCUT_PATH)))
  await run('reset-recursively', ITEM)
}

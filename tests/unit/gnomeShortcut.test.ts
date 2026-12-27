import { expect, it } from 'vitest'
import { addGnomeShortcut, captureCommand, hasGnomeShortcut, isGnomeWayland, parsePaths, removeGnomeShortcut, SHORTCUT_PATH } from '../../electron/gnomeShortcut'

const FLAMESHOT = '/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/custom0/'

function fake(list: string) {
  const calls: string[][] = []
  const state = { list }
  const run = async (...args: string[]) => {
    calls.push(args)
    if (args[0] === 'get') return state.list
    if (args[0] === 'set' && args[2] === 'custom-keybindings') state.list = args[3]
    return ''
  }
  return { run, calls, state }
}

it('is only for GNOME on Wayland', () => {
  const env = { XDG_SESSION_TYPE: 'wayland', XDG_CURRENT_DESKTOP: 'ubuntu:GNOME' }
  expect(isGnomeWayland('linux', env)).toBe(true)
  expect(isGnomeWayland('win32', env)).toBe(false)
  expect(isGnomeWayland('linux', { ...env, XDG_SESSION_TYPE: 'x11' })).toBe(false)
  expect(isGnomeWayland('linux', { ...env, XDG_CURRENT_DESKTOP: 'KDE' })).toBe(false)
  expect(isGnomeWayland('linux', {})).toBe(false)
})

it('reads the list, and refuses what it does not understand', () => {
  expect(parsePaths('@as []')).toEqual([])
  expect(parsePaths('[]')).toEqual([])
  expect(parsePaths("['/a/', '/b/']\n")).toEqual(['/a/', '/b/'])
  for (const bad of ['', 'nothing', "['/a/'", "['/a/' '/b/']"]) expect(() => parsePaths(bad)).toThrow()
})

it("adds the shortcut after the user's own, listing it last", async () => {
  const g = fake(`['${FLAMESHOT}']`)
  await addGnomeShortcut(g.run, '/opt/LockIN/lockin')
  expect(parsePaths(g.state.list)).toEqual([FLAMESHOT, SHORTCUT_PATH])
  expect(g.calls.at(-1)?.[2]).toBe('custom-keybindings')
  expect(await hasGnomeShortcut(g.run)).toBe(true)
})

it('keeps the keys of a shortcut that is there, and only updates the program', async () => {
  const g = fake(`['${SHORTCUT_PATH}']`)
  await addGnomeShortcut(g.run, '/opt/LockIN/lockin')
  expect(g.calls.filter((c) => c[0] === 'set').map((c) => c[2])).toEqual(['command'])
})

it("removes only LockIN's shortcut", async () => {
  const g = fake(`['${FLAMESHOT}', '${SHORTCUT_PATH}']`)
  await removeGnomeShortcut(g.run)
  expect(parsePaths(g.state.list)).toEqual([FLAMESHOT])
  const none = fake('@as []')
  await removeGnomeShortcut(none.run)
  expect(none.calls).toHaveLength(1)
})

it('changes nothing when the list cannot be read', async () => {
  const g = fake('garbage')
  await expect(addGnomeShortcut(g.run, '/x')).rejects.toThrow()
  await expect(removeGnomeShortcut(g.run)).rejects.toThrow()
  expect(g.calls.every((c) => c[0] === 'get')).toBe(true)
})

it('quotes the program for a shell', () => {
  expect(captureCommand('/opt/LockIN/lockin')).toBe("'/opt/LockIN/lockin' --capture")
  expect(captureCommand("/home/a b/it's.AppImage")).toBe("'/home/a b/it'\\''s.AppImage' --capture")
})

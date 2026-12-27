// @vitest-environment node
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  autostartEntry,
  autostartExec,
  DEFAULT_KEEP_IN_TRAY,
  parseStoredSettings,
  writeFileAtomic,
} from '../../electron/desktopSettings'

describe('parseStoredSettings', () => {
  it('defaults to keeping LockIN in the tray', () => {
    expect(DEFAULT_KEEP_IN_TRAY).toBe(true)
    expect(parseStoredSettings(null)).toEqual({ keepInTray: true, quickCapture: true, gnomeShortcut: false })
  })
  it('reads a stored false', () => {
    expect(parseStoredSettings('{"keepInTray":false}')).toEqual({ keepInTray: false, quickCapture: true, gnomeShortcut: false })
  })
  it('reads quickCapture on its own', () => {
    expect(parseStoredSettings('{"quickCapture":false}')).toEqual({ keepInTray: true, quickCapture: false, gnomeShortcut: false })
    expect(parseStoredSettings('{"quickCapture":1}')).toEqual({ keepInTray: true, quickCapture: true, gnomeShortcut: false })
  })
  it('remembers that GNOME has the shortcut', () => {
    expect(parseStoredSettings('{"gnomeShortcut":true}').gnomeShortcut).toBe(true)
    expect(parseStoredSettings('{"gnomeShortcut":"yes"}').gnomeShortcut).toBe(false)
  })
  it('falls back to the default on bad JSON or a wrong type', () => {
    expect(parseStoredSettings('garbage')).toEqual({ keepInTray: true, quickCapture: true, gnomeShortcut: false })
    expect(parseStoredSettings('null')).toEqual({ keepInTray: true, quickCapture: true, gnomeShortcut: false })
    expect(parseStoredSettings('{"keepInTray":"no"}')).toEqual({ keepInTray: true, quickCapture: true, gnomeShortcut: false })
  })
})

describe('autostart', () => {
  it('writes the exact desktop entry', () => {
    expect(autostartEntry('/opt/LockIN/lockin')).toBe(
      '[Desktop Entry]\nType=Application\nName=LockIN\nExec="/opt/LockIN/lockin" --hidden\nX-GNOME-Autostart-enabled=true\n',
    )
  })
  it('escapes the path inside the quoted Exec argument (Desktop Entry spec)', () => {
    expect(autostartEntry('/home/a$b/100%/x"y`z\\w/lockin')).toContain(
      'Exec="/home/a\\$b/100%%/x\\"y\\`z\\\\w/lockin" --hidden\n',
    )
  })
  it('prefers the AppImage path over the executable', () => {
    expect(autostartExec({ APPIMAGE: '/x.AppImage' }, '/e')).toBe('/x.AppImage')
    expect(autostartExec({}, '/e')).toBe('/e')
  })
})

describe('writeFileAtomic', () => {
  it('replaces the file and leaves no temp file behind', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'lockin-'))
    const file = path.join(dir, 'reminders-fired.json')
    writeFileAtomic(file, '{"a":1}')
    writeFileAtomic(file, '{"a":2}')
    expect(readFileSync(file, 'utf8')).toBe('{"a":2}')
    expect(readdirSync(dir)).toEqual(['reminders-fired.json'])
  })
})

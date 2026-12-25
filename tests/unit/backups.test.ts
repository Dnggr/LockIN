// @vitest-environment node
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeEach, expect, it } from 'vitest'
import { backupInfo, deleteBackups, isZip, KEEP_BACKUPS, saveBackup } from '../../electron/backups'

let dir: string
const zip = new Uint8Array(40)
zip.set([0x50, 0x4b])
beforeEach(() => { dir = path.join(mkdtempSync(path.join(tmpdir(), 'lockin-b-')), 'backups') })

it('has nothing before the first copy', () => {
  expect(backupInfo(dir)).toEqual({ dir, last: null, count: 0 })
})

it('keeps one file a day and the newest seven, and leaves other files alone', () => {
  for (let d = 1; d <= 9; d++) saveBackup(dir, zip, new Date(2026, 0, d))
  writeFileSync(path.join(dir, 'mine.zip'), 'x')
  const info = saveBackup(dir, zip, new Date(2026, 0, 9, 20))
  expect(info.count).toBe(KEEP_BACKUPS)
  expect(info.last).toBeGreaterThan(0)
  expect(readdirSync(dir).sort()).toEqual([3, 4, 5, 6, 7, 8, 9].map((d) => `lockin-backup-2026-01-0${d}.zip`).concat('mine.zip'))
  deleteBackups(dir)
  expect(readdirSync(dir)).toEqual(['mine.zip'])
})

it('takes only a zip', () => {
  expect(isZip(zip)).toBe(true)
  for (const bad of [null, 'PK', new Uint8Array(40), new Uint8Array([0x50, 0x4b])]) expect(isZip(bad)).toBe(false)
})

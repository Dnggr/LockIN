// Daily copies of a no-account user's data, kept by the main process. No Electron import, so it is unit-tested.
import { mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export interface BackupInfo {
  dir: string
  /** When the newest copy was written, or null. */
  last: number | null
  count: number
}

export const KEEP_BACKUPS = 7
const NAME = /^lockin-backup-\d{4}-\d{2}-\d{2}\.zip$/

const pad = (n: number) => String(n).padStart(2, '0')
export const backupName = (now: Date): string =>
  `lockin-backup-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.zip`

/** Newest first. Only files this module named: anything else in the folder is the user's. */
function list(dir: string): string[] {
  try {
    return readdirSync(dir).filter((f) => NAME.test(f)).sort().reverse()
  } catch {
    return []
  }
}

export function backupInfo(dir: string): BackupInfo {
  const files = list(dir)
  return { dir, last: files.length ? statSync(path.join(dir, files[0])).mtimeMs : null, count: files.length }
}

/** A zip with something in it, as the page builds it. */
export function isZip(data: unknown): data is Uint8Array {
  return data instanceof Uint8Array && data.length > 30 && data[0] === 0x50 && data[1] === 0x4b
}

/** One file a day; a second save on the same day replaces it. Older ones go only after the new one is complete. */
export function saveBackup(dir: string, data: Uint8Array, now: Date): BackupInfo {
  mkdirSync(dir, { recursive: true })
  const file = path.join(dir, backupName(now))
  writeFileSync(`${file}.tmp`, data)
  renameSync(`${file}.tmp`, file)
  for (const old of list(dir).slice(KEEP_BACKUPS)) rmSync(path.join(dir, old), { force: true })
  return backupInfo(dir)
}

export function deleteBackups(dir: string): void {
  for (const f of list(dir)) rmSync(path.join(dir, f), { force: true })
}

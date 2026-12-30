// @vitest-environment node
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { download, findFile, installerName, isNewer, isVersion, linuxResult, releaseFile } from '../../electron/updater'

const body = Buffer.from('the new installer')
const sha = createHash('sha256').update(body).digest('hex')
const url = 'https://github.com/Dnggr/LockIN/releases/download/v9.0.0/LockIN-Setup.exe'
const asset = { name: 'LockIN-Setup.exe', browser_download_url: url, size: body.length, digest: `sha256:${sha}` }
const file = { url, size: body.length, sha256: sha }
const answer = (data: BodyInit, status = 200) => vi.fn(async () => new Response(data, { status }))

let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'lockin-upd-')) })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('takes only plain versions, and compares them as numbers', () => {
  expect(isVersion('1.7.0')).toBe(true)
  for (const v of ['1.7', 'v1.7.0', '1.7.0/../../x', '', null, 1]) expect(isVersion(v)).toBe(false)
  expect(isNewer('1.10.0', '1.9.9')).toBe(true)
  expect(isNewer('1.7.0', '1.7.0')).toBe(false)
})

it('knows which installations can update themselves', () => {
  expect(installerName('win32', true, {}, 'C:\\x\\LockIN.exe')).toBe('LockIN-Setup.exe')
  expect(installerName('linux', true, {}, '/opt/LockIN/lockin')).toBe('LockIN.deb')
  expect(installerName('linux', true, { APPIMAGE: '/home/a/LockIN.AppImage' }, '/tmp/.mount/lockin')).toBeNull()
  expect(installerName('linux', true, {}, '/home/a/lockin/lockin')).toBeNull()
  expect(installerName('win32', false, {}, 'electron.exe')).toBeNull()
})

it('finds the file of a release, and refuses one it could not check', async () => {
  const f = answer(JSON.stringify({ assets: [{ name: 'other' }, asset] }))
  expect(await findFile(f, '9.0.0', 'LockIN-Setup.exe')).toEqual(file)
  expect(f).toHaveBeenCalledWith('https://api.github.com/repos/Dnggr/LockIN/releases/tags/v9.0.0', expect.anything())
  for (const bad of [
    { ...asset, digest: null }, { ...asset, digest: 'sha256:abc' }, { ...asset, size: 0 }, { ...asset, size: 9e9 },
    { ...asset, browser_download_url: 'https://github.com/other/x/releases/download/v9/LockIN-Setup.exe' }, { ...asset, name: 'x' },
  ]) expect(() => releaseFile({ assets: [bad] }, 'LockIN-Setup.exe')).toThrow('no usable')
  expect(() => releaseFile(null, 'LockIN-Setup.exe')).toThrow('no usable')
  await expect(findFile(answer('', 404), '9.0.0', 'LockIN-Setup.exe')).rejects.toThrow('404')
})

it('saves a good download, reports progress, and removes the one before', async () => {
  writeFileSync(join(dir, 'old.exe'), 'old')
  const percent = vi.fn()
  const to = await download(answer(body), file, dir, 'LockIN-Setup.exe', percent)
  expect(readFileSync(to)).toEqual(body)
  expect(percent).toHaveBeenLastCalledWith(100)
  expect(existsSync(join(dir, 'old.exe'))).toBe(false)
})

it.each([
  ['altered', Buffer.from('the bad installer'), 'damaged'],
  ['cut off', body.subarray(0, 5), 'damaged'],
  ['too long', Buffer.concat([body, body]), 'larger'],
])('a download that is %s does not stay', async (_what, data, message) => {
  await expect(download(answer(data), file, dir, 'LockIN-Setup.exe', () => {})).rejects.toThrow(message)
  expect(existsSync(join(dir, 'LockIN-Setup.exe'))).toBe(false)
})

it('a connection that breaks half way leaves nothing', async () => {
  const broken = vi.fn(async () => new Response(new ReadableStream({
    pull(c) { c.enqueue(new Uint8Array(3)); c.error(new Error('gone')) },
  })))
  await expect(download(broken, file, dir, 'LockIN-Setup.exe', () => {})).rejects.toThrow()
  expect(existsSync(join(dir, 'LockIN-Setup.exe'))).toBe(false)
})

it('tells a closed password dialog from a failure', () => {
  expect(linuxResult(0)).toEqual({ kind: 'started' })
  expect(linuxResult(126)).toEqual({ kind: 'cancelled' })
  expect(linuxResult(127)).toEqual({ kind: 'manual' })
  expect(linuxResult(100).kind).toBe('failed')
})

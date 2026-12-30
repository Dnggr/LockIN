// Fetches a release's installer and checks it. Nothing here runs until the user presses Update.
import { createHash } from 'node:crypto'
import { mkdirSync, rmSync } from 'node:fs'
import { open } from 'node:fs/promises'
import path from 'node:path'

/** Mirrors UpdateResult in src/platform.ts. */
export type UpdateResult = { kind: 'started' | 'manual' | 'cancelled' } | { kind: 'failed'; message: string }

export const RELEASE_API = 'https://api.github.com/repos/Dnggr/LockIN/releases/tags/v'
const DOWNLOADS = 'https://github.com/Dnggr/LockIN/releases/download/'
const MAX_BYTES = 500_000_000
/** No data for this long: the connection is gone. */
const STALL_MS = 60_000

export const isVersion = (v: unknown): v is string => typeof v === 'string' && /^\d+\.\d+\.\d+$/.test(v)

export function isNewer(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number))
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]
  return false
}

/** The file this installation updates from, or null when it cannot update itself (AppImage, a run from source). */
export function installerName(platform: string, packaged: boolean, env: NodeJS.ProcessEnv, execPath: string): string | null {
  if (!packaged) return null
  if (platform === 'win32') return 'LockIN-Setup.exe'
  if (platform === 'linux' && !env.APPIMAGE && execPath.startsWith('/opt/')) return 'LockIN.deb'
  return null
}

export interface ReleaseFile { url: string; size: number; sha256: string }

/** One file of a GitHub release. Throws unless it has a SHA-256 to check it with. */
export function releaseFile(release: unknown, name: string): ReleaseFile {
  const assets = (release as { assets?: unknown } | null)?.assets
  const a = (Array.isArray(assets) ? assets : []).find((x: { name?: unknown } | null) => x?.name === name) as
    { browser_download_url?: unknown; size?: unknown; digest?: unknown } | undefined
  const sha256 = /^sha256:([0-9a-f]{64})$/.exec(String(a?.digest))?.[1]
  const { browser_download_url: url, size } = a ?? {}
  if (typeof url !== 'string' || !url.startsWith(DOWNLOADS) || typeof size !== 'number' || size <= 0 || size > MAX_BYTES || !sha256) {
    throw new Error(`The release has no usable ${name}`)
  }
  return { url, size, sha256 }
}

type Fetch = (url: string, init: { signal: AbortSignal; headers?: Record<string, string> }) => Promise<Response>

export async function findFile(fetch: Fetch, version: string, name: string): Promise<ReleaseFile> {
  const res = await fetch(RELEASE_API + version, { signal: AbortSignal.timeout(20_000), headers: { Accept: 'application/vnd.github+json' } })
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
  return releaseFile(await res.json(), name)
}

/** Saves the file in a fresh `dir` and gives its path. Whatever goes wrong, an unchecked file never stays. */
export async function download(fetch: Fetch, file: ReleaseFile, dir: string, name: string, onPercent: (n: number) => void): Promise<string> {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const to = path.join(dir, name)
  const stop = new AbortController()
  let timer = setTimeout(() => stop.abort(), STALL_MS)
  try {
    const res = await fetch(file.url, { signal: stop.signal })
    if (!res.ok || !res.body) throw new Error(`GitHub answered ${res.status}`)
    const hash = createHash('sha256')
    const out = await open(to, 'wx')
    let got = 0
    let shown = -1
    try {
      const reader = res.body.getReader()
      for (let r = await reader.read(); !r.done; r = await reader.read()) {
        clearTimeout(timer)
        timer = setTimeout(() => stop.abort(), STALL_MS)
        got += r.value.length
        if (got > file.size) {
          stop.abort()
          throw new Error('The download is larger than it should be')
        }
        hash.update(r.value)
        await out.writeFile(r.value)
        const percent = Math.floor((got / file.size) * 100)
        if (percent !== shown) onPercent((shown = percent))
      }
    } finally {
      await out.close()
    }
    if (got !== file.size || hash.digest('hex') !== file.sha256) throw new Error('The download is damaged')
    return to
  } catch (err) {
    rmSync(to, { force: true })
    throw err
  } finally {
    clearTimeout(timer)
  }
}

/** Silent, waits for LockIN to close, and starts it again. */
export const WINDOWS_ARGS = ['--updated', '/S', '--force-run']
export const linuxCommand = (deb: string): [string, string[]] => ['pkexec', ['apt-get', 'install', '-y', '-o', 'DPkg::Lock::Timeout=60', deb]]

/** What pkexec's exit code means: 126 is a closed password dialog, 127 no dialog to be had. */
export function linuxResult(code: number | null): UpdateResult {
  if (code === 0) return { kind: 'started' }
  if (code === 126) return { kind: 'cancelled' }
  if (code === 127) return { kind: 'manual' }
  return { kind: 'failed', message: 'The system could not install the update.' }
}

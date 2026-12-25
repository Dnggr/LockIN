declare const __APP_VERSION__: string

export const APP_VERSION = __APP_VERSION__
export const DOWNLOAD_URL = 'https://github.com/Dnggr/LockIN#download'
const VERSION_URL = 'https://raw.githubusercontent.com/Dnggr/LockIN/main/downloads/version.json'

/** The version the download links give, which can be behind the source. */
export async function latestVersion(): Promise<string> {
  const res = await fetch(VERSION_URL, { cache: 'no-store', signal: AbortSignal.timeout(10_000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const { version } = (await res.json()) as { version?: unknown }
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Unexpected answer')
  return version
}

export function isNewer(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number))
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]
  return false
}

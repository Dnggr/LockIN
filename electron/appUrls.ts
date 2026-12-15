import path from 'node:path'

/** Pure helpers for main.ts (no Electron import, so they are unit-tested). */

export function isAppUrl(url: string, devServerUrl?: string): boolean {
  if (url.startsWith('app://lockin/')) return true
  if (!devServerUrl) return false
  try {
    return new URL(url).origin === new URL(devServerUrl).origin
  } catch {
    return false
  }
}

export type Resolved = { status: 200; file: string } | { status: 400 | 403 | 404 }

/** Maps an app://lockin/... URL to a file inside distDir, never outside it. */
export function resolveAppFile(requestUrl: string, distDir: string): Resolved {
  let url: URL
  let rel: string
  try {
    url = new URL(requestUrl)
    rel = decodeURIComponent(url.pathname)
  } catch {
    return { status: 400 }
  }
  if (url.host !== 'lockin') return { status: 404 }
  const file = path.normalize(path.join(distDir, rel === '/' ? 'index.html' : rel))
  const inside = path.relative(distDir, file)
  if (inside.startsWith('..') || path.isAbsolute(inside)) return { status: 403 }
  return { status: 200, file }
}

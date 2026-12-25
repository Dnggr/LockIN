import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'

/**
 * Writes `sw.js`: a service worker that keeps one whole build on the device, so the web app opens with no
 * internet. Files come from the build it was made with, never a mix: a new version is fetched in the
 * background and takes over once every LockIN tab is closed. The desktop and Android apps do not register it.
 */
export function offlinePlugin(publicDir: string): Plugin {
  return {
    name: 'lockin-offline',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const hash = createHash('sha256')
        const files = Object.values(bundle).filter((f) => !/^capture\.html$|^assets\/capture-|\.map$/.test(f.fileName))
        for (const f of files) hash.update(f.fileName).update(f.type === 'chunk' ? f.code : f.source)
        const extra = readdirSync(publicDir)
        for (const name of extra) hash.update(name).update(readFileSync(join(publicDir, name)))
        const list = [...files.map((f) => f.fileName), ...extra]
        this.emitFile({ type: 'asset', fileName: 'sw.js', source: worker(hash.digest('hex').slice(0, 12), list) })
      },
    },
  }
}

const worker = (version: string, files: string[]) => `const CACHE = 'lockin-app-${version}'
const FILES = ${JSON.stringify(files)}
const url = (file) => new URL(file, self.registration.scope).href

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(url(f), { cache: 'reload' })))))
})
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('lockin-app-') && key !== CACHE) await caches.delete(key)
    await self.clients.claim()
  })())
})
self.addEventListener('fetch', (e) => {
  const { request } = e
  // Firebase and anything else outside the app is none of our business.
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return
  const page = request.mode === 'navigate' && [self.registration.scope, url('index.html')].includes(request.url.split(/[?#]/)[0])
  // Hosts send Vary: Origin, which would make every script a miss. File names carry a hash, so the name is enough.
  e.respondWith(caches.open(CACHE).then((c) => c.match(page ? url('index.html') : request, { ignoreVary: true })).then((hit) => hit ?? fetch(request)))
})
`

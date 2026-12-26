import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Plugin } from 'vite'

const root = resolve(import.meta.dirname, '..')
/** Shipped, but not as JavaScript: base styles, and the Android side of the plugins. */
const ALSO = ['tailwindcss', '@capacitor/android']
const FILE = /^(licen[cs]e|copying|notice)(\.(md|txt))?$/i

/**
 * Writes `licenses.txt`: LockIN's own license, then the name, version and license text of every package that
 * ends up in the app. Those licenses ask for it. Taken from the build itself, so it cannot go out of date.
 */
export function licensesPlugin(): Plugin {
  return {
    name: 'lockin-licenses',
    apply: 'build',
    generateBundle: {
      order: 'pre',
      handler(_options, bundle) {
        const dirs = new Set(ALSO.map((name) => join(root, 'node_modules', name)))
        for (const f of Object.values(bundle)) {
          if (f.type !== 'chunk') continue
          for (const id of f.moduleIds) {
            const m = /^\0?(.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+)[\\/]/.exec(id)
            if (m) dirs.add(resolve(m[1]!))
          }
        }
        this.emitFile({ type: 'asset', fileName: 'licenses.txt', source: notices([...dirs]) })
      },
    },
  }
}

function notices(dirs: string[]): string {
  const apache = readFileSync(join(root, 'scripts/apache-2.0.txt'), 'utf8').trim()
  // Many packages share one text: print it once, under all of their names.
  const byText = new Map<string, Set<string>>()
  for (const dir of dirs) {
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name: string; version: string; license?: string; author?: string | { name?: string } }
    const files = readdirSync(dir).filter((f) => FILE.test(f)).map((f) => readFileSync(join(dir, f), 'utf8').replace(/\r/g, '').trim())
    if (!pkg.license) throw new Error(`${pkg.name} names no license`)
    const author = typeof pkg.author === 'string' ? pkg.author : pkg.author?.name
    const text = files.join('\n\n') || (pkg.license === 'Apache-2.0' ? apache : `${pkg.license} license.${author ? ` By ${author}.` : ''}`)
    if (!byText.has(text)) byText.set(text, new Set())
    byText.get(text)!.add(`${pkg.name} ${pkg.version} (${pkg.license})`)
  }
  const line = '-'.repeat(72)
  const parts = [...byText].map(([text, names]) => ({ names: [...names].sort(), text })).sort((a, b) => a.names[0]!.localeCompare(b.names[0]!))
  return [
    `LockIN\n\n${readFileSync(join(root, 'LICENSE'), 'utf8').trim()}`,
    'LockIN is built with the software below. The desktop app also contains Electron and Chromium, whose licenses are\nin the folder it is installed in. The Android app also contains AndroidX libraries, under the Apache License 2.0.',
    ...parts.map((p) => `${p.names.join('\n')}\n\n${p.text}`),
  ].join(`\n\n${line}\n\n`) + '\n'
}

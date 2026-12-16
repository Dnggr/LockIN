// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'

// The capture window is a second renderer on the same origin. If it loaded Firebase it would take
// over Firestore's IndexedDB ownership (forceOwnership) from the main window. So nothing reachable
// from its entry may touch firebase, src/firebase, src/sync or a store module.
const FORBIDDEN = /^firebase(\/|$)|^@firebase\/|(^|\/)firebase(\/|$)|(^|\/)sync(\/|$)|Store(\.\w+)?$/

function resolveFile(from: string, spec: string): string | null {
  const base = path.resolve(path.dirname(from), spec)
  for (const c of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
    if (existsSync(c) && /\.tsx?$/.test(c)) return c
  }
  return null
}

function specs(src: string): string[] {
  return [...src.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1])
}

/** Every import reachable from the entry, as "file -> spec" strings that hit the forbidden list. */
function violations(entry: string): string[] {
  const seen = new Set<string>()
  const hits: string[] = []
  const walk = (file: string): void => {
    if (seen.has(file)) return
    seen.add(file)
    for (const spec of specs(readFileSync(file, 'utf8'))) {
      if (FORBIDDEN.test(spec)) hits.push(`${file} -> ${spec}`)
      if (spec.startsWith('.')) {
        const next = resolveFile(file, spec)
        if (next) {
          if (FORBIDDEN.test(path.relative('src', next))) hits.push(`${file} -> ${next}`)
          else walk(next)
        }
      }
    }
  }
  walk(path.resolve(entry))
  return hits
}

it('nothing reachable from src/capture/main.tsx imports firebase, sync or a store', () => {
  expect(violations('src/capture/main.tsx')).toEqual([])
})

it('the scan really follows relative imports (it catches a planted chain)', () => {
  // src/main.tsx reaches ./firebase/app, ./sync and stores, so the scan must flag it.
  expect(violations('src/main.tsx').length).toBeGreaterThan(0)
})

it('capture.html loads only the capture entry', () => {
  const html = readFileSync('capture.html', 'utf8')
  expect(html).toContain('/src/capture/main.tsx')
  expect(html).not.toContain('/src/main.tsx')
})

// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f)
    return statSync(p).isDirectory() ? files(p) : [p]
  })
}

// The capture window is a second renderer on the same origin. If it loaded Firebase it would take
// over Firestore's IndexedDB ownership (forceOwnership) from the main window.
it('src/capture imports no firebase, sync or store modules', () => {
  const bad = /(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g
  const hits: string[] = []
  for (const f of files('src/capture').filter((f) => /\.tsx?$/.test(f))) {
    const src = readFileSync(f, 'utf8')
    for (const m of src.matchAll(bad)) {
      const spec = m[1]
      if (/firebase|\/sync(\/|$)|Store(\.|$)|Repo$|\/platform$|\.\.\/(notes|tasks|today|layout\/AppShell)/.test(spec)) hits.push(`${f}: ${spec}`)
    }
  }
  expect(hits).toEqual([])
})

it('capture.html loads only the capture entry', () => {
  const html = readFileSync('capture.html', 'utf8')
  expect(html).toContain('/src/capture/main.tsx')
  expect(html).not.toContain('/src/main.tsx')
})

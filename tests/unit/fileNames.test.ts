import { readdirSync } from 'node:fs'
import { expect, it } from 'vitest'

it('no two source files differ only in letter case: Windows and macOS would import the wrong one', () => {
  const names = readdirSync('src', { recursive: true, encoding: 'utf8' }).map((f) => f.replace(/\.[^./\\]*$/, ''))
  const seen = new Map<string, string>()
  const clashes: string[] = []
  for (const n of new Set(names)) {
    const other = seen.get(n.toLowerCase())
    if (other) clashes.push(`${other} and ${n}`)
    seen.set(n.toLowerCase(), n)
  }
  expect(clashes).toEqual([])
})

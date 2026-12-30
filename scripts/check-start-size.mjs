// Guard: the code loaded at start must stay small. The note editor (and Markdown import) load on demand;
// this fails the build check if a static import pulls them back into an entry.
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

// Minified static JS of the main page. Raised from 1,060,000 for the themes and updates of 1.7 and the events of 1.8:
// events have to be read at start, for their reminders.
const MAIN_LIMIT_BYTES = 1_080_000

const isEditor = (pkg) => pkg.startsWith('@tiptap/') || pkg.startsWith('prosemirror-') || pkg === 'linkifyjs' || pkg === 'marked'
const isHeavyForCapture = (pkg) => pkg === 'firebase' || pkg.startsWith('@firebase/') || pkg.startsWith('@tiptap/')

const root = fileURLToPath(new URL('..', import.meta.url))

export function packageOf(id) {
  const parts = id.replace(/^\0/, '').split('?')[0].split(/[\\/]node_modules[\\/]/)
  if (parts.length < 2) return null
  const [a, b] = parts.at(-1).split(/[\\/]/)
  return a.startsWith('@') ? `${a}/${b}` : a
}

// The chunk and everything it reaches through static imports.
function staticChunks(chunks, entry) {
  const byFile = new Map(chunks.map((c) => [c.fileName, c]))
  const seen = new Set([entry])
  for (const chunk of seen) for (const file of chunk.imports) if (byFile.has(file)) seen.add(byFile.get(file))
  return [...seen]
}

// Shortest static import path from the entry module to `target`, or null.
function importChain(from, target, importedIds) {
  const parent = new Map([[from, null]])
  for (const id of parent.keys()) {
    if (id === target) break
    for (const next of importedIds(id)) if (!parent.has(next)) parent.set(next, id)
  }
  if (!parent.has(target)) return null
  const chain = []
  for (let id = target; id !== null; id = parent.get(id)) chain.unshift(id)
  return chain
}

const short = (id) => id.replace(/^\0/, '').replace(root, '')

// One line per forbidden package, with the shortest chain that reaches any of its modules.
function offenders(set, entry, forbidden, importedIds) {
  const found = new Map()
  for (const chunk of set) {
    for (const id of chunk.moduleIds) {
      const pkg = packageOf(id)
      if (!pkg || !forbidden(pkg)) continue
      const chain = importChain(entry.facadeModuleId, id, importedIds)
      const best = found.get(pkg)
      if (!best || (chain && (!best.chain || chain.length < best.chain.length))) found.set(pkg, { chain, id, chunk })
    }
  }
  return [...found].sort(([a], [b]) => a.localeCompare(b)).map(([pkg, { chain, id, chunk }]) =>
    chain
      ? `  ${pkg}: ${chain.map(short).join('\n      -> ')}`
      : `  ${pkg}: ${short(id)} is in ${chunk.fileName} (no static import chain: chunking put it there)`,
  )
}

export function check(chunks, importedIds, limit = MAIN_LIMIT_BYTES) {
  const lines = []
  let ok = true
  const rule = (pass, text, details = []) => {
    ok &&= pass
    lines.push(`${pass ? 'PASS' : 'FAIL'} ${text}`, ...details)
  }
  const load = (name) => {
    const entry = chunks.find((c) => c.isEntry && c.name === name)
    if (!entry) throw new Error(`no "${name}" entry chunk in the build`)
    const set = staticChunks(chunks, entry)
    return { entry, set, bytes: set.reduce((n, c) => n + Buffer.byteLength(c.code), 0) }
  }
  const main = load('main')
  const capture = load('capture')
  const size = (n) => `${n.toLocaleString('en-US')} bytes`

  const editor = offenders(main.set, main.entry, isEditor, importedIds)
  rule(!editor.length, `main has no editor packages (static JS ${size(main.bytes)})`, editor)
  rule(main.bytes <= limit, `main static JS ${size(main.bytes)}, limit ${size(limit)}`)
  const heavy = offenders(capture.set, capture.entry, isHeavyForCapture, importedIds)
  rule(!heavy.length, `capture has no firebase or tiptap (static JS ${size(capture.bytes)})`, heavy)

  const packages = new Map()
  for (const chunk of main.set) {
    for (const [id, m] of Object.entries(chunk.modules)) {
      const pkg = packageOf(id)
      if (pkg) packages.set(pkg, (packages.get(pkg) ?? 0) + m.renderedLength)
    }
  }
  lines.push('Largest packages in main (rendered length, before minification):')
  for (const [pkg, n] of [...packages].sort((a, b) => b[1] - a[1]).slice(0, 5)) lines.push(`  ${pkg}: ${size(n)}`)
  return { ok, lines }
}

export async function bundle() {
  process.env.NODE_ENV = 'production'
  const imports = new Map()
  const result = await build({
    root,
    mode: 'production',
    logLevel: 'error',
    envDir: false, // same sizes with or without .env.local
    build: { write: false },
    plugins: [{
      name: 'record-static-imports',
      buildEnd() {
        for (const id of this.getModuleIds()) imports.set(id, this.getModuleInfo(id).importedIds)
      },
    }],
  })
  const chunks = [result].flat().flatMap((r) => r.output).filter((o) => o.type === 'chunk')
  return { chunks, importedIds: (id) => imports.get(id) ?? [] }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { chunks, importedIds } = await bundle()
    const { ok, lines } = check(chunks, importedIds)
    console.log(lines.join('\n'))
    process.exitCode = ok ? 0 : 1
  } catch (error) {
    console.error(`FAIL could not check: ${error.stack ?? error}`)
    process.exitCode = 1
  }
}

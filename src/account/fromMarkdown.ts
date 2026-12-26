/** Markdown to TipTap JSON, and text files to a tree of notes. Pure: no DOM, no HTML rendering, no writes. */
import { getSchema } from '@tiptap/core'
import { marked, type Token, type Tokens } from 'marked'
import { noteExtensions } from '../notes/noteExtensions'
import { contentBytes, MAX_TITLE_LENGTH, NOTE_LIMIT_BYTES } from '../notes/pageModel'
import type { ImportedNote, TextFile } from './importTypes'

type LinkTo = (title: string) => string | null
/** The picture file an address in the note means, or null. */
type PictureAt = (address: string) => string | null
const NO_PICTURES: PictureAt = () => null
type Mark = { type: string; attrs?: { href: string } }
type Node = { type: string; text?: string; attrs?: Record<string, unknown>; marks?: Mark[]; content?: Node[] }

/** Deeper than any real note; past it the file is read as plain lines. */
const MAX_DEPTH = 100

let schema: ReturnType<typeof getSchema> | null = null

/** The doc as the schema stores it (merged text, ordered marks, default attrs). Throws when it is not valid. */
function finish(content: Node[]): string {
  schema ??= getSchema(noteExtensions({ createTask: () => null }))
  const doc = schema.nodeFromJSON({ type: 'doc', content: content.length ? content : [paragraph([])] })
  doc.check()
  return JSON.stringify(doc.toJSON())
}

const paragraph = (content: Node[]): Node => (content.length ? { type: 'paragraph', content } : { type: 'paragraph' })
/** Among text for now: `lift` gives it its own line, as a note has it. */
const pictureNode = (imageId: string, alt: string): Node => ({ type: 'noteImage', attrs: { imageId, alt: alt.trim() || null } })
const textNode = (text: string, marks: Mark[] = []): Node[] =>
  text === '' ? [] : [marks.length ? { type: 'text', text, marks } : { type: 'text', text }]

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '©', reg: '®', trade: '™', hellip: '…',
  mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', bull: '•', middot: '·',
  times: '×', divide: '÷', deg: '°', plusmn: '±', frac12: '½', frac14: '¼', frac34: '¾', ne: '≠', le: '≤', ge: '≥',
  larr: '←', rarr: '→', uarr: '↑', darr: '↓', check: '✓', euro: '€', pound: '£', yen: '¥', cent: '¢', sect: '§', para: '¶',
}

/** One pass, so `&amp;lt;` stays `&lt;`. Only the common names are known; others are left as written. */
function decode(s: string): string {
  return s.replace(/&(#[xX][0-9a-fA-F]{1,6}|#\d{1,7}|[a-zA-Z][a-zA-Z0-9]*);/g, (all, name: string) => {
    if (name[0] !== '#') return Object.hasOwn(NAMED, name) ? NAMED[name] : all
    const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1))
    return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '\ufffd'
  })
}

/**
 * Footnote marks (`[^1]`) are swapped too, or marked takes a definition for a link and drops its text.
 * `[[…]]` is swapped for `\uE000n\uE001` before lexing, so Markdown never reads inside it. Those two
 * characters, when the file holds them itself, are stashed the same way.
 */
const STASH = /[\uE000\uE001]|(?<!\\)(?:\[\[[^[\]\n\uE000\uE001]+\]\]|\[\^[^[\]\n\s\uE000\uE001]+\])(?!\()/g
const HELD = /(!?)\uE000(\d+)\uE001/g

interface Ctx {
  held: string[]
  linkTo: LinkTo
  pictureAt: PictureAt
}

/** Puts the original text back, for places that are not running text (code, HTML, addresses). */
const restore = (s: string, ctx: Ctx): string => s.replace(HELD, (_, bang: string, i: string) => bang + ctx.held[Number(i)])

/** The note a `[[…]]` points at: the whole target first, so titles holding `#` or `|` still match. */
function target(link: string, linkTo: LinkTo): string | null {
  const inner = link.slice(2, -2)
  const beforeBar = inner.split('|')[0]
  for (const title of new Set([inner, beforeBar, beforeBar.split('#')[0]])) {
    const id = title.trim() ? linkTo(title.trim()) : null
    if (id !== null) return id
  }
  return null
}

/** Running text with `[[…]]` placeholders to text and noteLink nodes. `read` decodes the parts between them. */
function withLinks(s: string, marks: Mark[], ctx: Ctx, read: (part: string) => string = decode): Node[] {
  const out: Node[] = []
  let text = ''
  let at = 0
  for (const m of s.matchAll(HELD)) {
    text += read(s.slice(at, m.index))
    at = m.index + m[0].length
    const original = ctx.held[Number(m[2])]
    const picture = m[1] && original.startsWith('[[') ? ctx.pictureAt(original.slice(2, -2).split('|')[0]) : null
    if (picture !== null) {
      out.push(...textNode(text, marks), pictureNode(picture, ''))
      text = ''
      continue
    }
    const id = original.startsWith('[[') ? target(original, ctx.linkTo) : null
    if (id === null) {
      text += m[1] + original
      continue
    }
    // An Obsidian embed of a note (`![[Title]]`) becomes a plain link: the `!` is dropped.
    out.push(...textNode(text, marks), { type: 'noteLink', attrs: { pageId: id } })
    text = ''
  }
  out.push(...textNode(text + read(s.slice(at)), marks))
  return out
}

/** `code` excludes every other mark. A link is worth more than the code style, so it wins over `code`. */
function addMark(marks: Mark[], mark: Mark): Mark[] {
  if (marks.some((m) => m.type === mark.type)) return marks
  if (mark.type === 'link') return [...marks.filter((m) => m.type !== 'code'), mark]
  if (mark.type === 'code') return marks.some((m) => m.type === 'link') ? marks : [mark]
  return marks.some((m) => m.type === 'code') ? marks : [...marks, mark]
}

const SAFE_HREF = /^(https?:|mailto:)/i
const BR = /^<br\s*\/?>$/i
const HARD_BREAK: Node = { type: 'hardBreak' }
const softBreaks = (s: string) => decode(s.replace(/[ \t]*\n[ \t]*/g, ' '))

function inline(tokens: Token[], marks: Mark[], ctx: Ctx, depth: number): Node[] {
  if (depth > MAX_DEPTH) throw new RangeError('too deep')
  const out: Node[] = []
  const nested = (t: Token, mark: Mark) => inline((t as Tokens.Strong).tokens, addMark(marks, mark), ctx, depth + 1)
  for (const t of tokens) {
    switch (t.type) {
      case 'text':
      case 'escape':
        if ('tokens' in t && t.tokens) out.push(...inline(t.tokens, marks, ctx, depth + 1))
        // `raw`, not `text`: marked has already decoded some entities in `text`, which would decode twice.
        else if (t.type === 'escape') out.push(...textNode(t.text as string, marks))
        else out.push(...withLinks(t.raw, marks, ctx, softBreaks))
        break
      case 'strong':
        out.push(...nested(t, { type: 'bold' }))
        break
      case 'em':
        out.push(...nested(t, { type: 'italic' }))
        break
      case 'del':
        out.push(...nested(t, { type: 'strike' }))
        break
      case 'codespan':
        out.push(...textNode(restore(t.text as string, ctx), addMark(marks, { type: 'code' })))
        break
      case 'br':
        out.push(HARD_BREAK)
        break
      case 'link': {
        const link = t as Tokens.Link
        const href = restore(decode(link.href), ctx)
        const inner = SAFE_HREF.test(href) ? addMark(marks, { type: 'link', attrs: { href } }) : marks
        const label = inline(link.tokens, inner, ctx, depth + 1)
        out.push(...(label.length ? label : textNode(inner === marks ? '' : href, inner)))
        break
      }
      case 'image': {
        const image = t as Tokens.Image
        const href = restore(decode(image.href), ctx)
        const picture = ctx.pictureAt(href)
        if (picture !== null) {
          out.push(pictureNode(picture, restore(decode(image.text), ctx)))
          break
        }
        // Inside a link, that link stays; the picture's own address is not kept.
        const web = /^https?:/i.test(href) && !marks.some((m) => m.type === 'link')
        const inner = web ? addMark(marks, { type: 'link', attrs: { href } }) : marks
        const alt = withLinks(image.text, inner, ctx)
        out.push(...(alt.length ? alt : textNode(web ? href : '', inner)))
        break
      }
      case 'checkbox':
        break
      default:
        // Raw HTML stays as written, except a line break.
        if (BR.test((t as Tokens.HTML).raw.trim())) out.push(HARD_BREAK)
        else out.push(...textNode(restore((t as Tokens.HTML).raw, ctx), marks))
    }
  }
  return out
}

/** A block of raw HTML: the literal lines, joined by hard breaks. */
function htmlBlock(raw: string, ctx: Ctx): Node {
  const lines = raw.replace(/\n+$/, '').split(/<br\s*\/?>\n|\n/i)
  const content: Node[] = []
  for (const [i, line] of lines.entries()) {
    if (i > 0) content.push(HARD_BREAK)
    for (const [j, part] of line.split(/<br\s*\/?>/i).entries()) {
      if (j > 0) content.push(HARD_BREAK)
      content.push(...textNode(restore(part, ctx)))
    }
  }
  return paragraph(content)
}

/** A first line that is only a box: marked does not read it as a task. */
const EMPTY_TASK = /^\[([ xX])\]$/

function list(token: Tokens.List, ctx: Ctx, depth: number): Node[] {
  const out: Node[] = []
  let group = null as Node | null
  for (const [index, item] of token.items.entries()) {
    const [first, ...rest] = item.tokens
    const line = first?.type === 'text' || first?.type === 'paragraph' ? (first as Tokens.Text) : null
    const empty = line && EMPTY_TASK.exec(line.text.trim())
    const task = item.task || Boolean(empty)
    const type = task ? 'taskList' : token.ordered ? 'orderedList' : 'bulletList'
    // Task and plain items cannot share a list, so a mixed one becomes several in a row.
    if (group?.type !== type) {
      group = { type, content: [] }
      if (type === 'orderedList') group.attrs = { start: (token.start === '' ? 1 : token.start) + index }
      out.push(group)
    }
    const body = blocks(empty ? rest : item.tokens, ctx, depth + 1)
    if (body[0]?.type !== 'paragraph') body.unshift(paragraph([]))
    group.content!.push(
      task
        ? { type: 'taskItem', attrs: { checked: empty ? empty[1] !== ' ' : Boolean(item.checked) }, content: body }
        : { type: 'listItem', content: body },
    )
  }
  return out
}

function trimText(nodes: Node[], i: number, space: RegExp) {
  const n = nodes[i]
  if (n?.type === 'text' && !n.marks) nodes[i] = { ...n, text: n.text!.replace(space, '') }
}

const isBlank = (n: Node) => n.type === 'hardBreak' || (n.type === 'text' && n.text!.trim() === '')

/** A paragraph as blocks: the text before, between and after its pictures, and each picture on a line of its own. */
function lift(content: Node[]): Node[] {
  if (!content.some((n) => n.type === 'noteImage')) return [paragraph(content)]
  const out: Node[] = []
  let part: Node[] = []
  const flush = () => {
    while (part.length && isBlank(part[0])) part.shift()
    while (part.length && isBlank(part[part.length - 1])) part.pop()
    trimText(part, 0, /^[ \t]+/)
    trimText(part, part.length - 1, /[ \t]+$/)
    if (part.length) out.push(paragraph(part))
    part = []
  }
  for (const n of content) {
    if (n.type !== 'noteImage') {
      part.push(n)
      continue
    }
    flush()
    out.push(n)
  }
  flush()
  return out
}

/** Text that has to stay in one piece (a heading), and the pictures in it, which go under it. */
function apart(content: Node[]): [text: Node[], pictures: Node[]] {
  return [content.filter((n) => n.type !== 'noteImage'), content.filter((n) => n.type === 'noteImage')]
}

function blocks(tokens: Token[], ctx: Ctx, depth: number): Node[] {
  if (depth > MAX_DEPTH) throw new RangeError('too deep')
  const out: Node[] = []
  // A tight list item holds bare `text` tokens: neighbours make one paragraph.
  let loose: Token[] = []
  const flush = () => {
    if (!loose.length) return
    const content = inline(loose, [], ctx, depth)
    // Spaces at either end are Markdown's, not the note's (one is left over after a tight checkbox).
    trimText(content, 0, /^[ \t]+/)
    trimText(content, content.length - 1, /[ \t]+$/)
    out.push(...lift(content.filter((n) => n.text !== '')))
    loose = []
  }
  for (const t of tokens) {
    if (t.type === 'text' || t.type === 'checkbox') {
      loose.push(t)
      continue
    }
    flush()
    switch (t.type) {
      case 'space':
      case 'def':
        break
      case 'paragraph':
        loose = (t as Tokens.Paragraph).tokens
        flush()
        break
      case 'heading': {
        const heading = t as Tokens.Heading
        const [content, pictures] = apart(inline(heading.tokens, [], ctx, depth))
        if (content.length || !pictures.length) out.push({ type: 'heading', attrs: { level: heading.depth }, ...(content.length ? { content } : {}) })
        out.push(...pictures)
        break
      }
      case 'list':
        out.push(...list(t as Tokens.List, ctx, depth))
        break
      case 'blockquote': {
        const inner = blocks((t as Tokens.Blockquote).tokens, ctx, depth + 1)
        out.push({ type: 'blockquote', content: inner.length ? inner : [paragraph([])] })
        break
      }
      case 'code': {
        const code = t as Tokens.Code
        const language = decode(restore(code.lang ?? '', ctx)).trim().split(/\s+/)[0]
        // A fence around one blank line is how our exporter writes an empty block.
        // Blank lines after an indented block are not part of it, though marked keeps one.
        const text = code.codeBlockStyle === 'indented' ? code.text.replace(/\n+$/, '') : code.text
        const content = textNode(text === '\n' ? '' : restore(text, ctx))
        out.push({ type: 'codeBlock', attrs: { language: language || null }, ...(content.length ? { content } : {}) })
        break
      }
      case 'hr':
        out.push({ type: 'horizontalRule' })
        break
      case 'table': {
        const table = t as Tokens.Table
        const row = (cells: Tokens.TableCell[], type: string): Node => ({
          type: 'tableRow',
          content: cells.map((c) => ({ type, content: lift(inline(c.tokens, [], ctx, depth)) })),
        })
        out.push({ type: 'table', content: [row(table.header, 'tableHeader'), ...table.rows.map((r) => row(r, 'tableCell'))] })
        break
      }
      default:
        out.push(htmlBlock(t.raw, ctx))
    }
  }
  flush()
  return out
}

/** No BOM, `\n` line ends only. */
const clean = (s: string) => s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')

/** A blank line right after the opening `---` means a horizontal rule, which is what our exporter writes. */
const FRONT_MATTER = /^---[ \t]*\n(?![ \t]*\n)(?:([\s\S]*?)\n)??(?:---|\.\.\.)[ \t]*(?:\n|$)/

function splitFrontMatter(source: string): { meta: string; body: string } {
  const m = FRONT_MATTER.exec(source)
  return m ? { meta: m[1] ?? '', body: source.slice(m[0].length) } : { meta: '', body: source }
}

function stash(source: string, linkTo: LinkTo, pictureAt = NO_PICTURES): { text: string; ctx: Ctx } {
  const held: string[] = []
  const text = source.replace(STASH, (found) => `\uE000${held.push(found) - 1}\uE001`)
  return { text, ctx: { held, linkTo, pictureAt } }
}

/** One paragraph per line, `[[…]]` still a link. No recursion, so it works for any input. */
function plainDoc(source: string, linkTo: LinkTo): string {
  const lines = source.replace(/\n$/, '').split('\n')
  return finish(
    lines.map((line) => {
      const { text, ctx } = stash(line, linkTo)
      return paragraph(withLinks(text, [], ctx, (part) => part))
    }),
  )
}

function bodyToDoc(body: string, linkTo: LinkTo, pictureAt = NO_PICTURES): string {
  try {
    const { text, ctx } = stash(body, linkTo, pictureAt)
    return finish(blocks(marked.lexer(text, { gfm: true, breaks: false }), ctx, 0))
  } catch {
    // Nesting deep enough to overflow, or a shape the schema refuses: keep the words.
    return plainDoc(body, linkTo)
  }
}

/** Markdown to a TipTap doc JSON string. `linkTo` gives the page id for a `[[Title]]`, or null to keep the text. */
export function fromMarkdown(md: string, linkTo: LinkTo = () => null, pictureAt?: PictureAt): string {
  return bodyToDoc(splitFrontMatter(clean(md)).body, linkTo, pictureAt)
}

// ---- files to notes ----

const EXTENSION = /\.(md|markdown|txt)$/i
const NOTION_ID = / [0-9a-f]{32}$/i
const withoutId = (name: string) => name.replace(NOTION_ID, '').trim()
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

interface Entry {
  /** File name without extension, or folder name, as given. */
  raw: string
  path: string
  file?: TextFile
  children: Entry[]
}
interface Dir {
  files: Entry[]
  dirs: Map<string, Dir>
}

/** Folders join the file of the same name (exactly first, then ignoring Notion ids) or become empty notes. */
function entries(dir: Dir, path: string): Entry[] {
  const out = [...dir.files]
  const claimed = new Set<Entry>()
  let waiting = [...dir.dirs]
  for (const same of [(a: string, b: string) => a === b, (a: string, b: string) => withoutId(a).toLowerCase() === withoutId(b).toLowerCase()]) {
    waiting = waiting.filter(([name, sub]) => {
      const owner = dir.files.find((f) => !claimed.has(f) && same(f.raw, name))
      if (!owner) return true
      claimed.add(owner)
      owner.children = entries(sub, `${path}${name}/`)
      return false
    })
  }
  for (const [name, sub] of waiting) out.push({ raw: name, path: path + name, children: entries(sub, `${path}${name}/`) })
  return out.sort((a, b) => byName.compare(withoutId(a.raw), withoutId(b.raw)) || byName.compare(a.path, b.path))
}

function fileTree(files: TextFile[]): Entry[] {
  const root: Dir = { files: [], dirs: new Map() }
  for (const file of files) {
    let parts = file.path.split('/').filter((s) => s !== '' && s !== '.')
    // An absurdly deep path is cut, not allowed to overflow the stack.
    if (parts.length > 50) parts = [...parts.slice(0, 49), parts[parts.length - 1]]
    const name = parts.pop() ?? ''
    let dir = root
    for (const part of parts) {
      let next = dir.dirs.get(part)
      if (!next) dir.dirs.set(part, (next = { files: [], dirs: new Map() }))
      dir = next
    }
    dir.files.push({ raw: name.replace(EXTENSION, ''), path: file.path, file, children: [] })
  }
  let top = entries(root, '')
  // One folder around everything, with no file of its own, is only the packaging.
  while (top.length === 1 && !top[0].file) top = top[0].children
  return top
}

/** `title:` from front matter, or ''. */
function metaTitle(meta: string): string {
  const value = /^title:[ \t]*(.*)$/m.exec(meta)?.[1].trim() ?? ''
  if (/^[|>][+-]?$/.test(value)) return ''
  if (value.length > 1 && value.startsWith('"') && value.endsWith('"')) return value.slice(1, -1).replace(/\\(["\\])/g, '$1').trim()
  if (value.length > 1 && value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1).replace(/''/g, "'").trim()
  return value
}

/** Without a first heading that only repeats the title. */
function dropTitleHeading(content: string, title: string): string {
  const doc = JSON.parse(content) as { content: Node[] }
  const first = doc.content[0]
  if (first.type !== 'heading' || (first.content ?? []).map((n) => n.text ?? '').join('').trim() !== title) return content
  return finish(doc.content.slice(1))
}

/** Finds pictures by path from the note's folder, then from the top, then by file name alone, as Obsidian does. */
function pictureFinder(paths: Iterable<string>): (from: string, address: string) => string | null {
  const byPath = new Map<string, string>()
  const byFile = new Map<string, string>()
  const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1)
  for (const path of paths) {
    const key = path.toLowerCase()
    if (!byPath.has(key)) byPath.set(key, path)
    if (!byFile.has(fileName(key))) byFile.set(fileName(key), path)
  }
  const resolve = (path: string) => {
    const out: string[] = []
    for (const part of path.split('/')) {
      if (part === '..') out.pop()
      else if (part !== '' && part !== '.') out.push(part)
    }
    return out.join('/').toLowerCase()
  }
  return (from, address) => {
    if (byPath.size === 0 || /^[a-z][a-z0-9+.-]+:/i.test(address)) return null
    const tries = [address]
    try {
      tries.push(decodeURIComponent(address), decodeURIComponent(address.replace(/[?#].*$/, '')))
    } catch { /* a % that is only a % */ }
    const folder = from.slice(0, from.lastIndexOf('/') + 1)
    for (const t of tries.map((s) => s.trim().replace(/\\/g, '/'))) {
      const found = byPath.get(resolve(folder + t)) ?? byPath.get(resolve(t)) ?? byFile.get(fileName(resolve(t)))
      if (found !== undefined) return found
    }
    return null
  }
}

interface Source {
  key: string
  /** Of the file, for pictures given relative to it. */
  path: string
  parent: Source | null
  title: string
  stem: string
  body: string
  plain: boolean
}

/** Work done in one go before the window gets a turn. */
const SLICE_MS = 30

/**
 * Text files to notes, parents before children. A note too large to store is left out and counted.
 * Hands the event loop back between files, so a large import does not freeze the window.
 */
export async function notesFromFiles(
  files: TextFile[],
  existing: (title: string) => string | null,
  onProgress?: (done: number, total: number) => void,
  pictures: Iterable<string> = [],
): Promise<{ notes: ImportedNote[]; failed: number }> {
  const sources: Source[] = []
  const findPicture = pictureFinder(pictures)
  const failed = new Set<Source>()
  let unreadable = 0

  let since = performance.now()
  const breathe = async () => {
    if (performance.now() - since < SLICE_MS) return
    await new Promise((resolve) => setTimeout(resolve, 0))
    since = performance.now()
  }

  const walk = async (nodes: Entry[], parent: Source | null) => {
    for (const entry of nodes) {
      await breathe()
      let source: Source | null = null
      try {
        const plain = /\.txt$/i.test(entry.file?.path ?? '')
        const text = clean(entry.file?.text ?? '')
        const { meta, body } = plain ? { meta: '', body: text } : splitFrontMatter(text)
        const title = (metaTitle(meta) || withoutId(entry.raw)).slice(0, MAX_TITLE_LENGTH).trim() || 'Untitled'
        // The key holds a `:`, which no stored page id does.
        source = { key: `import:${sources.length + 1}`, path: entry.file?.path ?? '', parent, title, stem: entry.raw, body, plain }
        sources.push(source)
      } catch {
        unreadable++
      }
      await walk(entry.children, source ?? parent)
    }
  }
  await walk(fileTree(files), null)

  // Titles win over file names; earlier notes win over later ones.
  const index = new Map<string, Source[]>()
  const add = (name: string, source: Source) => {
    const k = name.trim().toLowerCase()
    const list = index.get(k)
    if (list) list.push(source)
    else index.set(k, [source])
  }
  for (const s of sources) add(s.title, s)
  for (const s of sources) {
    add(s.stem, s)
    add(withoutId(s.stem), s)
  }

  const used = new Map<Source, Set<Source>>()
  const results = new Map<Source, string>()
  const convert = (source: Source) => {
    const links = new Set<Source>()
    used.set(source, links)
    const linkTo = (title: string): string | null => {
      const last = title.slice(title.lastIndexOf('/') + 1)
      for (const name of [title, last]) {
        const found = index.get(name.replace(EXTENSION, '').trim().toLowerCase())?.find((s) => !failed.has(s))
        if (found) {
          links.add(found)
          return found.key
        }
      }
      return existing(title) ?? (last !== title ? existing(last) : null)
    }
    try {
      // Far over the limit whatever it converts to: do not spend time parsing it.
      if (source.body.length > NOTE_LIMIT_BYTES * 4) throw new RangeError('too large')
      let content = source.plain ? plainDoc(source.body, linkTo) : bodyToDoc(source.body, linkTo, (address) => findPicture(source.path, address))
      if (!source.plain) content = dropTitleHeading(content, source.title)
      if (contentBytes(content) > NOTE_LIMIT_BYTES) throw new RangeError('too large')
      results.set(source, content)
    } catch {
      failed.add(source)
      results.delete(source)
    }
  }

  for (const [i, source] of sources.entries()) {
    convert(source)
    onProgress?.(i + 1, sources.length)
    await breathe()
  }
  // Links to a note that turned out to fail are made again without it.
  for (let seen = 0; seen < failed.size; ) {
    seen = failed.size
    for (const s of sources) {
      if (failed.has(s) || ![...used.get(s)!].some((l) => failed.has(l))) continue
      convert(s)
      await breathe()
    }
  }

  const notes: ImportedNote[] = []
  for (const source of sources) {
    const content = results.get(source)
    if (content === undefined) continue
    let parent = source.parent
    while (parent && failed.has(parent)) parent = parent.parent
    notes.push({ key: source.key, parentKey: parent?.key ?? null, title: source.title, content })
  }
  return { notes, failed: failed.size + unreadable }
}

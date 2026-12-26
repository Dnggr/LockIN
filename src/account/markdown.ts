import { buildTree, type Page, type TreeNode } from '../notes/pageModel'

interface Mark { type: string; attrs?: { href?: string } }
interface Node {
  type?: string
  text?: string
  attrs?: { imageId?: string | null; alt?: string | null; pageId?: string | null; level?: number; language?: string | null; checked?: boolean; start?: number; colspan?: number; rowspan?: number; taskId?: string | null }
  marks?: Mark[]
  content?: Node[]
}

function inline(n: Node): string {
  if (n.type === 'hardBreak') return '  \n'
  if (n.type === 'noteLink') return `[[${linkTitle(n.attrs?.pageId)}]]`
  if (n.type !== 'text') return (n.content ?? []).map(inline).join('')
  const raw = n.text ?? ''
  if (!n.marks?.length) return raw
  // Delimiters hug the text: spaces at either end go outside them.
  const lead = /^\s*/.exec(raw)![0]
  const trail = raw.length > lead.length ? /\s*$/.exec(raw)![0] : ''
  let s = raw.slice(lead.length, raw.length - trail.length)
  if (!s) return raw
  for (const m of n.marks) {
    if (m.type === 'bold') s = `**${s}**`
    else if (m.type === 'italic') s = `*${s}*`
    else if (m.type === 'strike') s = `~~${s}~~`
    else if (m.type === 'code') s = `\`${s}\``
    else if (m.type === 'link' && m.attrs?.href) s = `[${s}](${m.attrs.href})`
  }
  return lead + s + trail
}

const indent = (text: string, pad: string, skipFirst = false) =>
  text.split('\n').map((l, i) => (l === '' || (skipFirst && i === 0) ? l : pad + l)).join('\n')

/** Done state of the tasks being exported, by id: a linked item shows its task's state, as the editor does. */
let taskDone: ReadonlyMap<string, boolean> = new Map()
const isChecked = (n: Node): boolean => (n.attrs?.taskId ? taskDone.get(n.attrs.taskId) : undefined) ?? Boolean(n.attrs?.checked)

/** Title of the note a link points at, or null when it cannot be found: set for the length of one export. */
let noteTitle: (id: string) => string | null = () => null
const linkTitle = (id: string | null | undefined): string => (id ? noteTitle(id) : null) ?? 'Missing note'

/** Path of a picture from the note being written, or null when it does not come along. */
let imageFile: (id: string) => string | null = () => null

const LISTS = new Set(['bulletList', 'orderedList', 'taskList'])

/** Continuation lines line up under the list marker (`- ` or `1. `), not under a task checkbox. */
function item(n: Node, marker: string, width = marker.length): string {
  let body = ''
  for (const [i, child] of (n.content ?? []).entries()) {
    // A nested list hugs the line above it; other blocks are separate paragraphs.
    if (i > 0) body += LISTS.has(child.type ?? '') ? '\n' : '\n\n'
    body += block(child)
  }
  return marker + indent(body, ' '.repeat(width), true)
}

/** Backslash a leading character that Markdown would read as a heading, quote or list. */
function escapeLead(text: string): string {
  return text.replace(/^(#|>|-|\+|\*)/, '\\$1').replace(/^(\d+)\./, '$1\\.')
}

/** Everything in a cell on one line, as a Markdown table needs it. */
const cell = (n: Node): string =>
  blocks(n.content ?? [], '\n').replace(/\|/g, '\\|').replace(/ *\n+ */g, '<br>').trim()

/** Markdown has no merged cells: one is written where it starts, the rest of its place stays empty. Its first row is always the header. */
function table(n: Node): string {
  const grid: string[][] = []
  for (const [y, row] of (n.content ?? []).entries()) {
    let x = 0
    for (const c of row.content ?? []) {
      while (grid[y]?.[x] !== undefined) x++
      const [w, h] = [c.attrs?.colspan ?? 1, c.attrs?.rowspan ?? 1]
      for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) (grid[y + dy] ??= [])[x + dx] = dy + dx === 0 ? cell(c) : ''
      x += w
    }
  }
  const width = Math.max(0, ...grid.map((r) => r.length))
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`
  const rows = grid.map((r) => line(Array.from({ length: width }, (_, i) => r[i] ?? '')))
  return [rows[0], line(Array.from({ length: width }, () => '---')), ...rows.slice(1)].join('\n')
}

function block(n: Node): string {
  switch (n.type) {
    case 'heading':
      return `${'#'.repeat(Math.min(Math.max(n.attrs?.level ?? 1, 1), 6))} ${inline(n)}`
    case 'paragraph': {
      const first = n.content?.[0]
      if (first?.type === 'text' && !first.marks?.length) {
        return inline({ ...n, content: [{ ...first, text: escapeLead(first.text ?? '') }, ...n.content!.slice(1)] })
      }
      return inline(n)
    }
    case 'bulletList':
      return (n.content ?? []).map((i) => item(i, '- ')).join('\n')
    case 'orderedList': {
      const start = n.attrs?.start ?? 1
      return (n.content ?? []).map((i, idx) => item(i, `${start + idx}. `)).join('\n')
    }
    case 'taskList':
      return (n.content ?? []).map((i) => item(i, isChecked(i) ? '- [x] ' : '- [ ] ', 2)).join('\n')
    case 'taskItem': // stray item outside a taskList
      return item(n, isChecked(n) ? '- [x] ' : '- [ ] ', 2)
    case 'blockquote':
      return blocks(n.content ?? [], '\n\n')
        .split('\n')
        .map((l) => (l ? `> ${l}` : '>'))
        .join('\n')
    case 'codeBlock': {
      const text = inline(n)
      const fence = '`'.repeat(Math.max(3, ...(text.match(/`+/g) ?? []).map((r) => r.length + 1)))
      return `${fence}${n.attrs?.language ?? ''}\n${text}\n${fence}`
    }
    case 'table':
      return n.content?.length ? table(n) : ''
    case 'noteImage': {
      const path = n.attrs?.imageId ? imageFile(n.attrs.imageId) : null
      const alt = (n.attrs?.alt || 'Picture').replace(/[[\]\n]/g, ' ')
      return path ? `![${alt}](${path})` : `[${alt}]`
    }
    case 'horizontalRule':
      return '---'
    default:
      return inline(n)
  }
}

function blocks(nodes: Node[], sep: string): string {
  return nodes.map(block).join(sep)
}

/** TipTap JSON to Markdown. Anything that is not a TipTap doc gives ''. `tasksDone` maps live task ids to done; `titleOf` gives a live note's title for `[[Title]]` links (null: `[[Missing note]]`). */
export function toMarkdown(
  content: string,
  tasksDone: ReadonlyMap<string, boolean> = new Map(),
  titleOf: (id: string) => string | null = () => null,
  pathOf: (id: string) => string | null = () => null,
): string {
  let doc: Node
  try {
    doc = JSON.parse(content)
  } catch {
    return ''
  }
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.content)) return ''
  taskDone = tasksDone
  noteTitle = titleOf
  imageFile = pathOf
  let out: string
  try {
    out = blocks(doc.content, '\n\n')
  } finally {
    taskDone = new Map()
    noteTitle = () => null
    imageFile = () => null
  }
  return out ? out + '\n' : ''
}

function safeName(title: string): string {
  const name = title.replace(/[/\\:*?"<>|\x00-\x1f]/g, '-').trim().slice(0, 80).trim()
  // Empty, `.`/`..` and dot-files are not usable names.
  return !name || name.startsWith('.') ? 'Untitled' : name
}

/** id to `notes/Root/Child.md`. Trashed pages are left out. Duplicate sibling names get ` (2)`, ` (3)`. */
export function notePaths(pages: Page[]): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (nodes: TreeNode[], dir: string) => {
    const used = new Set<string>()
    for (const { page, children } of nodes) {
      const base = safeName(page.title)
      let name = base
      for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n})`
      used.add(name.toLowerCase())
      out.set(page.id, `${dir}/${name}.md`)
      walk(children, `${dir}/${name}`)
    }
  }
  walk(buildTree(pages), 'notes')
  return out
}

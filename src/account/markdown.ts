import { buildTree, type Page, type TreeNode } from '../notes/pageModel'

interface Mark { type: string; attrs?: { href?: string } }
interface Node {
  type?: string
  text?: string
  attrs?: { level?: number; language?: string | null; checked?: boolean; start?: number }
  marks?: Mark[]
  content?: Node[]
}

function inline(n: Node): string {
  if (n.type === 'hardBreak') return '  \n'
  if (n.type !== 'text') return (n.content ?? []).map(inline).join('')
  let s = n.text ?? ''
  for (const m of n.marks ?? []) {
    if (m.type === 'bold') s = `**${s}**`
    else if (m.type === 'italic') s = `*${s}*`
    else if (m.type === 'strike') s = `~~${s}~~`
    else if (m.type === 'code') s = `\`${s}\``
    else if (m.type === 'link' && m.attrs?.href) s = `[${s}](${m.attrs.href})`
  }
  return s
}

const indent = (text: string, pad: string, skipFirst = false) =>
  text.split('\n').map((l, i) => (l === '' || (skipFirst && i === 0) ? l : pad + l)).join('\n')

function item(n: Node, marker: string): string {
  const body = blocks(n.content ?? [], '\n')
  return marker + indent(body, ' '.repeat(marker.length), true)
}

function block(n: Node): string {
  switch (n.type) {
    case 'heading':
      return `${'#'.repeat(Math.min(Math.max(n.attrs?.level ?? 1, 1), 6))} ${inline(n)}`
    case 'paragraph':
      return inline(n)
    case 'bulletList':
      return (n.content ?? []).map((i) => item(i, '- ')).join('\n')
    case 'orderedList': {
      const start = n.attrs?.start ?? 1
      return (n.content ?? []).map((i, idx) => item(i, `${start + idx}. `)).join('\n')
    }
    case 'taskList':
      return (n.content ?? []).map((i) => item(i, i.attrs?.checked ? '- [x] ' : '- [ ] ')).join('\n')
    case 'taskItem': // stray item outside a taskList
      return item(n, n.attrs?.checked ? '- [x] ' : '- [ ] ')
    case 'blockquote':
      return blocks(n.content ?? [], '\n\n')
        .split('\n')
        .map((l) => (l ? `> ${l}` : '>'))
        .join('\n')
    case 'codeBlock':
      return `\`\`\`${n.attrs?.language ?? ''}\n${inline(n)}\n\`\`\``
    case 'horizontalRule':
      return '---'
    default:
      return inline(n)
  }
}

function blocks(nodes: Node[], sep: string): string {
  return nodes.map(block).join(sep)
}

/** TipTap JSON to Markdown. Anything that is not a TipTap doc gives ''. */
export function toMarkdown(content: string): string {
  let doc: Node
  try {
    doc = JSON.parse(content)
  } catch {
    return ''
  }
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.content)) return ''
  const out = blocks(doc.content, '\n\n')
  return out ? out + '\n' : ''
}

function safeName(title: string): string {
  const name = title.replace(/[/\\:*?"<>|]/g, '-').trim().slice(0, 80).trim()
  return name || 'Untitled'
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

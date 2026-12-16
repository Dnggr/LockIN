/** Builds TipTap JSON notes in the format the editor reads (StarterKit + TaskList). */
export type Node = { type: string; attrs?: Record<string, unknown>; content?: Node[]; text?: string }

const text = (t: string): Node[] => (t === '' ? [] : [{ type: 'text', text: t }])
const withContent = (type: string, t: string, attrs?: Record<string, unknown>): Node => {
  const content = text(t)
  return { type, ...(attrs ? { attrs } : {}), ...(content.length ? { content } : {}) }
}

export const heading = (level: 1 | 2 | 3, t: string): Node => withContent('heading', t, { level })
export const paragraph = (t = ''): Node => withContent('paragraph', t)
export const bullets = (items: string[]): Node => ({
  type: 'bulletList',
  content: items.map((i) => ({ type: 'listItem', content: [paragraph(i)] })),
})
export const tasks = (items: string[]): Node => ({
  type: 'taskList',
  content: items.map((i) => ({ type: 'taskItem', attrs: { checked: false }, content: [paragraph(i)] })),
})
/** A paragraph of text and note links: strings are text, `{ link: id }` is a noteLink. */
export const richParagraph = (parts: Array<string | { link: string }>): Node => ({
  type: 'paragraph',
  content: parts.flatMap((p): Node[] => (typeof p === 'string' ? text(p) : [{ type: 'noteLink', attrs: { pageId: p.link } }])),
})
export const docString = (nodes: Node[]): string => JSON.stringify({ type: 'doc', content: nodes })

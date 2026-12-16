import { marked } from 'marked'
import { describe, expect, it } from 'vitest'
import { notePaths, toMarkdown } from '../../src/account/markdown'
import type { Page } from '../../src/notes/pageModel'

const doc = (...content: unknown[]) => JSON.stringify({ type: 'doc', content })
const p = (...content: unknown[]) => ({ type: 'paragraph', content })
const t = (text: string, marks?: unknown[]) => ({ type: 'text', text, ...(marks ? { marks } : {}) })
const li = (...content: unknown[]) => ({ type: 'listItem', content })

describe('toMarkdown', () => {
  it('headings 1-3', () => {
    const c = doc(
      { type: 'heading', attrs: { level: 1 }, content: [t('A')] },
      { type: 'heading', attrs: { level: 2 }, content: [t('B')] },
      { type: 'heading', attrs: { level: 3 }, content: [t('C')] },
    )
    expect(toMarkdown(c)).toBe('# A\n\n## B\n\n### C\n')
  })

  it('nested bullet list two deep', () => {
    const c = doc({
      type: 'bulletList',
      content: [li(p(t('one')), { type: 'bulletList', content: [li(p(t('inner')), { type: 'bulletList', content: [li(p(t('deep')))] })] }), li(p(t('two')))],
    })
    expect(toMarkdown(c)).toBe('- one\n  - inner\n    - deep\n- two\n')
  })

  it('ordered list', () => {
    const c = doc({ type: 'orderedList', attrs: { start: 1 }, content: [li(p(t('a'))), li(p(t('b')))] })
    expect(toMarkdown(c)).toBe('1. a\n2. b\n')
  })

  it('task items', () => {
    const c = doc({
      type: 'taskList',
      content: [
        { type: 'taskItem', attrs: { checked: false }, content: [p(t('todo'))] },
        { type: 'taskItem', attrs: { checked: true, taskId: 'x' }, content: [p(t('done'))] },
      ],
    })
    expect(toMarkdown(c)).toBe('- [ ] todo\n- [x] done\n')
  })

  it('marks', () => {
    const c = doc(
      p(
        t('b', [{ type: 'bold' }]), t(' '),
        t('i', [{ type: 'italic' }]), t(' '),
        t('c', [{ type: 'code' }]), t(' '),
        t('s', [{ type: 'strike' }]), t(' '),
        t('l', [{ type: 'link', attrs: { href: 'https://x.test' } }]),
      ),
    )
    expect(toMarkdown(c)).toBe('**b** *i* `c` ~~s~~ [l](https://x.test)\n')
  })

  it('blockquote, code block with language, rule, hard break', () => {
    const c = doc(
      { type: 'blockquote', content: [p(t('q1')), p(t('q2'))] },
      { type: 'codeBlock', attrs: { language: 'ts' }, content: [t('const a = 1')] },
      { type: 'horizontalRule' },
      p(t('x'), { type: 'hardBreak' }, t('y')),
    )
    expect(toMarkdown(c)).toBe('> q1\n>\n> q2\n\n```ts\nconst a = 1\n```\n\n---\n\nx  \ny\n')
  })

  const task = (checked: boolean, ...content: unknown[]) => ({ type: 'taskItem', attrs: { checked }, content })

  it('task list nested two deep indents by the list marker (2), and renders nested', () => {
    const c = doc({
      type: 'taskList',
      content: [task(false, p(t('a')), { type: 'taskList', content: [task(true, p(t('b')), { type: 'taskList', content: [task(false, p(t('c')))] })] })],
    })
    const md = toMarkdown(c)
    expect(md).toBe('- [ ] a\n  - [x] b\n    - [ ] c\n')
    const html = marked.parse(md, { async: false }) as string
    expect(html.match(/<ul>/g)).toHaveLength(3)
  })

  it('task item and bullet with two paragraphs stay separate paragraphs in the item', () => {
    const c = doc(
      { type: 'taskList', content: [task(false, p(t('one')), p(t('two')))] },
      { type: 'bulletList', content: [li(p(t('x')), p(t('y')))] },
    )
    expect(toMarkdown(c)).toBe('- [ ] one\n\n  two\n\n- x\n\n  y\n')
    const html = marked.parse('- x\n\n  y\n', { async: false }) as string
    expect(html).toContain('<p>y</p>')
  })

  it('escapes a leading markdown character in paragraph text', () => {
    const c = doc(p(t('# not a heading')), p(t('- not a list')), p(t('1. nope')), p(t('> quote')), p(t('+ plus')), p(t('* star')), p(t('# b', [{ type: 'bold' }])))
    expect(toMarkdown(c)).toBe('\\# not a heading\n\n\\- not a list\n\n1\\. nope\n\n\\> quote\n\n\\+ plus\n\n\\* star\n\n**# b**\n')
  })

  it('moves spaces out of mark delimiters', () => {
    expect(toMarkdown(doc(p(t('bold ', [{ type: 'bold' }]), t('x'))))).toBe('**bold** x\n')
    expect(toMarkdown(doc(p(t(' it', [{ type: 'italic' }]))))).toBe(' *it*\n')
    expect(toMarkdown(doc(p(t('  ', [{ type: 'bold' }]), t('x'))))).toBe('  x\n')
  })

  it('code fence is longer than any backtick run inside', () => {
    expect(toMarkdown(doc({ type: 'codeBlock', content: [t('a ``` b')] }))).toBe('````\na ``` b\n````\n')
    expect(toMarkdown(doc({ type: 'codeBlock', content: [t('plain')] }))).toBe('```\nplain\n```\n')
  })

  it('invalid or empty input gives empty string', () => {
    expect(toMarkdown('')).toBe('')
    expect(toMarkdown('not json')).toBe('')
    expect(toMarkdown('{"foo":1}')).toBe('')
    expect(toMarkdown('null')).toBe('')
  })
})

const page = (id: string, title: string, parentId: string | null = null, order = 1, deletedAt: number | null = null): Page => ({
  id, title, content: '', parentId, order, updatedAt: 0, syncedAt: null, deletedAt,
})

describe('notePaths', () => {
  it('nests children under the root title', () => {
    const m = notePaths([page('r', 'Root'), page('c', 'Child', 'r')])
    expect(m.get('r')).toBe('notes/Root.md')
    expect(m.get('c')).toBe('notes/Root/Child.md')
  })
  it('dedupes siblings, replaces illegal characters, Untitled, omits trashed', () => {
    const m = notePaths([
      page('a', 'Same', null, 1), page('b', 'Same', null, 2),
      page('c', 'a/b\\c:d*e?f"g<h>i|j', null, 3), page('d', '', null, 4),
      page('e', 'Gone', null, 5, 123), page('f', 'x'.repeat(100), null, 6),
    ])
    expect(m.get('a')).toBe('notes/Same.md')
    expect(m.get('b')).toBe('notes/Same (2).md')
    expect(m.get('c')).toBe('notes/a-b-c-d-e-f-g-h-i-j.md')
    expect(m.get('d')).toBe('notes/Untitled.md')
    expect(m.has('e')).toBe(false)
    expect(m.get('f')).toBe(`notes/${'x'.repeat(80)}.md`)
  })
  it('dot names, dot-files and control characters', () => {
    const m = notePaths([page('a', '..'), page('k', 'child', 'a'), page('b', 'line\none', null, 2), page('c', '.hidden', null, 3), page('d', '   ', null, 4)])
    expect(m.get('a')).toBe('notes/Untitled.md')
    expect(m.get('k')).toBe('notes/Untitled/child.md')
    expect(m.get('b')).toBe('notes/line-one.md')
    expect(m.get('c')).toBe('notes/Untitled (2).md')
    expect(m.get('d')).toBe('notes/Untitled (3).md')
  })
})

describe('linked task items', () => {
  const task = (taskId: string | null, checked: boolean, text: string) => ({
    type: 'taskList',
    content: [{ type: 'taskItem', attrs: { checked, taskId }, content: [p(t(text))] }],
  })
  it('uses the linked task\'s done state over the note\'s own attr', () => {
    const c = doc(task('a', false, 'done elsewhere'), task('b', true, 'reopened'), task(null, true, 'plain'), task('gone', true, 'purged'))
    const done = new Map([['a', true], ['b', false]])
    expect(toMarkdown(c, done)).toBe('- [x] done elsewhere\n\n- [ ] reopened\n\n- [x] plain\n\n- [x] purged\n')
  })
  it('without a task map the attr is used', () => {
    expect(toMarkdown(doc(task('a', true, 'x')))).toBe('- [x] x\n')
  })
})

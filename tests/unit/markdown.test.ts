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
})

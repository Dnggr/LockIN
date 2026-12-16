import { describe, expect, it } from 'vitest'
import { bullets, docString, heading, paragraph, tasks } from '../../src/notes/docBuilder'

describe('docBuilder', () => {
  it('builds headings, bullets and unchecked tasks', () => {
    const doc = JSON.parse(docString([heading(2, 'A'), bullets(['x']), tasks(['y'])]))
    expect(doc).toEqual({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'A' }] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] }] },
        { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'y' }] }] }] },
      ],
    })
  })

  it('an empty paragraph has no content', () => {
    expect(paragraph()).toEqual({ type: 'paragraph' })
    expect(paragraph('')).toEqual({ type: 'paragraph' })
  })
})

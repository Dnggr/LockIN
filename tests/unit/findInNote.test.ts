import { Editor } from '@tiptap/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeFind, FindInNote, findState, setFindQuery, stepFind } from '../../src/notes/findInNote'
import { noteExtensions } from '../../src/notes/noteExtensions'

let editor: Editor
const p = (...content: object[]) => ({ type: 'paragraph', content })
const t = (text: string, bold = false) => ({ type: 'text', text, ...(bold ? { marks: [{ type: 'bold' }] } : {}) })
const found = () => findState(editor as never).matches.map((m) => editor.state.doc.textBetween(m.from, m.to))

beforeEach(() => {
  editor = new Editor({
    extensions: [...noteExtensions({ createTask: () => null }), FindInNote],
    content: { type: 'doc', content: [p(t('Buy ri'), t('ce', true), t(' and more RICE')), p({ type: 'hardBreak' }, t('rice (x) '), t('İ rice'))] },
  })
})
afterEach(() => editor.destroy())

describe('find in note', () => {
  it('finds every match, ignoring case, through formatting and after a line break', () => {
    setFindQuery(editor as never, 'rice')
    expect(found()).toEqual(['rice', 'RICE', 'rice', 'rice'])
  })
  it('takes special characters as they are, and does not join paragraphs', () => {
    setFindQuery(editor as never, '(x)')
    expect(found()).toEqual(['(x)'])
    setFindQuery(editor as never, 'RICErice')
    expect(found()).toEqual([])
  })
  it('steps around both ends', () => {
    setFindQuery(editor as never, 'rice')
    expect(findState(editor as never).index).toBe(0)
    stepFind(editor as never, -1)
    expect(findState(editor as never).index).toBe(3)
    stepFind(editor as never, 1)
    expect(findState(editor as never).index).toBe(0)
  })
  it('follows edits', () => {
    setFindQuery(editor as never, 'rice')
    editor.commands.setContent({ type: 'doc', content: [p(t('one rice'))] })
    expect(found()).toEqual(['rice'])
  })
  it('never changes the note, and closing selects the match', () => {
    const update = vi.fn()
    editor.on('update', update)
    const before = JSON.stringify(editor.getJSON())
    setFindQuery(editor as never, 'more')
    closeFind(editor as never)
    expect(JSON.stringify(editor.getJSON())).toBe(before)
    expect(update).not.toHaveBeenCalled()
    const { from, to } = editor.state.selection
    expect(editor.state.doc.textBetween(from, to)).toBe('more')
    expect(findState(editor as never).matches).toEqual([])
  })
})

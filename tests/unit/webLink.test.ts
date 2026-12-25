import { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { noteExtensions } from '../../src/notes/noteExtensions'
import { linkAt, openWebLink, setWebLink, toHref } from '../../src/notes/webLink'

it.each([
  ['example.com', 'https://example.com'],
  [' https://example.com/a?b=c ', 'https://example.com/a?b=c'],
  ['http://example.com', 'http://example.com'],
  ['me@example.com', 'mailto:me@example.com'],
  ['tel:123', 'tel:123'],
  ['localhost:3000/x', 'https://localhost:3000/x'],
  ['example.com:8080', 'https://example.com:8080'],
])('%s opens %s', (typed, href) => expect(toHref(typed)).toBe(href))

it.each(['', 'hello', 'two words.com', 'javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x', 'JavaScript:1'])('refuses %j', (typed) =>
  expect(toHref(typed)).toBeNull())

it('opens only web, mail and phone addresses', () => {
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  expect(openWebLink('javascript:alert(1)')).toBe(false)
  expect(openWebLink('../x')).toBe(false)
  expect(open).not.toHaveBeenCalled()
  expect(openWebLink('https://a.b')).toBe(true)
  expect(open).toHaveBeenCalledWith('https://a.b', '_blank', 'noopener,noreferrer')
  open.mockRestore()
})

describe('in a note', () => {
  let editor: Editor
  const make = (text: string) => {
    editor = new Editor({ extensions: noteExtensions({ createTask: () => null }), content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } })
    return editor as never
  }
  afterEach(() => editor.destroy())
  const html = () => editor.getHTML().replace(/ (target|rel|class)="[^"]*"/g, '')

  it('links the selected text, then changes the address of the whole link from anywhere in it', () => {
    const e = make('see my site now')
    editor.commands.setTextSelection({ from: 5, to: 12 })
    setWebLink(e, 'https://a.com', 'a.com')
    expect(html()).toBe('<p>see <a href="https://a.com">my site</a> now</p>')
    editor.commands.setTextSelection(7)
    expect(linkAt(e)).toEqual({ href: 'https://a.com', from: 5, to: 12 })
    setWebLink(e, 'https://b.com', 'b.com')
    expect(html()).toBe('<p>see <a href="https://b.com">my site</a> now</p>')
  })
  it('adds the address as text when nothing is selected', () => {
    const e = make('at ')
    editor.commands.setTextSelection(4)
    setWebLink(e, 'https://a.com', 'a.com')
    expect(html()).toContain('at <a href="https://a.com">a.com</a>')
  })
  it('is no link outside one, or when the selection reaches past it', () => {
    const e = make('see my site now')
    expect(linkAt(e)).toBeNull()
    editor.commands.setTextSelection({ from: 5, to: 12 })
    setWebLink(e, 'https://a.com', 'a.com')
    editor.commands.setTextSelection({ from: 5, to: 14 })
    expect(linkAt(e)).toBeNull()
  })
})

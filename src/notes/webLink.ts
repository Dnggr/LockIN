import { getMarkRange, type Editor } from '@tiptap/react'

const OPENABLE = /^(https?:\/\/|mailto:|tel:)\S/i

/** What was typed as an address that can be opened, or null. `example.com` and `me@example.com` are enough. */
export function toHref(typed: string): string | null {
  const s = typed.trim()
  if (s === '' || /\s/.test(s)) return null
  if (OPENABLE.test(s)) return s
  if (/^[^@/:]+@[^@/:]+\.[^@/:]+$/.test(s)) return `mailto:${s}`
  // Another scheme (javascript:, file:) is refused; `localhost:3000` is a host and port.
  if (/^[a-z][a-z0-9+.-]*:(?!\d+(\/|$))/i.test(s)) return null
  const url = `https://${s}`
  try {
    const { hostname } = new URL(url)
    return hostname.includes('.') || hostname === 'localhost' ? url : null
  } catch {
    return null
  }
}

/** Opens outside the app: the browser, or the mail or phone app. Anything else in a stored note is ignored. */
export function openWebLink(href: string): boolean {
  if (!OPENABLE.test(href)) return false
  window.open(href, '_blank', 'noopener,noreferrer')
  return true
}

export interface LinkAt { href: string; from: number; to: number }

/** The link the cursor is in, or that the selection lies in. */
export function linkAt(editor: Editor): LinkAt | null {
  const { selection, schema } = editor.state
  const type = schema.marks.link
  const range = getMarkRange(selection.$from, type)
  if (!range || selection.to > range.to) return null
  const href: unknown = editor.state.doc.nodeAt(range.from)?.marks.find((m) => m.type === type)?.attrs.href
  return typeof href === 'string' && href !== '' ? { href, ...range } : null
}

/** Puts the link on the selected text, on the link the cursor is in, or as new text at the cursor. */
export function setWebLink(editor: Editor, href: string, typed: string): void {
  const at = linkAt(editor)
  const chain = editor.chain().focus()
  if (at) chain.setTextSelection(at).setLink({ href }).setTextSelection(at.to).run()
  else if (!editor.state.selection.empty) chain.setLink({ href }).run()
  else chain.insertContent([{ type: 'text', text: typed.trim(), marks: [{ type: 'link', attrs: { href } }] }, { type: 'text', text: ' ' }]).run()
}

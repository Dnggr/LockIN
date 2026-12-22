import { mergeAttributes, Node } from '@tiptap/core'
import { ReactNodeViewRenderer } from '@tiptap/react'
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from '@tiptap/suggestion'
import { PluginKey } from '@tiptap/pm/state'
import type { Page } from './pageModel'
import { NoteLinkView } from './NoteLinkView'

export const MISSING_NOTE = 'Missing note'
export const MAX_SUGGESTIONS = 8

/** A note a link can point at. */
export interface LinkTarget { id: string; title: string; /** A row that makes a new note with this title. */ create?: boolean }

export const CREATE_PREFIX = 'create:'

export interface SuggestState {
  items: LinkTarget[]
  /** Inserts the link for a target in place of the typed `[[query`. */
  pick: (item: LinkTarget) => void
  /** Caret box in viewport coordinates, or null when it cannot be measured. */
  rect: DOMRect | null
}

export interface NoteLinkOptions {
  /** The note being edited: it is left out of the list. */
  currentPageId: string | null
  /** Reads the live pages when the list is built. */
  getPages: () => Page[]
  /** Makes a note with this title and returns its id. Absent: the list never offers to create one. */
  createPage?: (title: string) => string
  /** Called as the suggestion opens, updates and closes (null). Absent: no `[[` suggestion (read-only views). */
  onSuggest: ((state: SuggestState | null) => void) | null
  /** Asked first for each key while the list is open. Returns true when it used the key. */
  onSuggestKey: ((event: KeyboardEvent) => boolean) | null
}

/** Live pages that can be linked to, best matches first: title starts with the query, then contains it, max 8. */
export function linkCandidates(pages: Page[], query: string, currentId: string | null): LinkTarget[] {
  const q = query.trim().toLowerCase()
  const starts: Page[] = []
  const has: Page[] = []
  const rest: Page[] = []
  for (const p of pages) {
    if (p.deletedAt !== null || p.id === currentId) continue
    const t = p.title.toLowerCase()
    if (q === '') rest.push(p)
    else if (t.startsWith(q)) starts.push(p)
    else if (t.includes(q)) has.push(p)
  }
  const recent = (a: Page, b: Page) => b.updatedAt - a.updatedAt
  return [...starts.sort(recent), ...has.sort(recent), ...rest.sort(recent)]
    .slice(0, MAX_SUGGESTIONS)
    .map((p) => ({ id: p.id, title: p.title }))
}

/** The rows of the `[[` list: the matches, or, when nothing matches a typed query, a row that makes the note. */
export function suggestItems(pages: Page[], query: string, currentId: string | null, canCreate: boolean): LinkTarget[] {
  const found = linkCandidates(pages, query, currentId)
  const title = query.trim()
  if (found.length > 0 || !title || !canCreate) return found
  return [{ id: `${CREATE_PREFIX}${title}`, title, create: true }]
}

/**
 * Inline link to another note. Only `{ pageId }` is stored: the title is looked up when drawn, so a
 * rename never leaves old text behind.
 */
export const NoteLink = Node.create<NoteLinkOptions>({
  name: 'noteLink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addOptions() {
    return { currentPageId: null, getPages: () => [], onSuggest: null, onSuggestKey: null }
  },

  addAttributes() {
    return {
      pageId: {
        default: null,
        parseHTML: (el: HTMLElement) => el.getAttribute('data-page-id'),
        renderHTML: (attrs: Record<string, unknown>) => (attrs.pageId ? { 'data-page-id': attrs.pageId } : {}),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-note-link]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes({ 'data-note-link': '' }, HTMLAttributes)]
  },

  // Plain-text copy: the title as it is now, or Missing note.
  renderText({ node }) {
    const id = node.attrs.pageId as string | null
    const p = id ? this.options.getPages().find((x) => x.id === id) : undefined
    return `[[${p && p.deletedAt === null ? p.title || 'Untitled' : MISSING_NOTE}]]`
  },

  addNodeView() {
    return ReactNodeViewRenderer(NoteLinkView, { as: 'span', className: 'inline' })
  },

  addProseMirrorPlugins() {
    const { onSuggest, onSuggestKey } = this.options
    if (!onSuggest) return []
    return [
      Suggestion<LinkTarget, LinkTarget>({
        editor: this.editor,
        pluginKey: new PluginKey('noteLinkSuggestion'),
        char: '[[',
        // Also right after a word or bracket: see[[ and ([[ count.
        allowedPrefixes: null,
        allowSpaces: true,
        // Only while writing: opening a note that ends in a stray `[[` must not cover it with the list.
        // Not inside code: a code block, or text carrying the code mark.
        allow: ({ state, range }) => {
          if (!this.editor.isFocused) return false
          const $from = state.doc.resolve(range.from)
          if ($from.parent.type.spec.code) return false
          return !state.doc.rangeHasMark(range.from, range.to, state.schema.marks.code)
        },
        items: ({ query }) => suggestItems(this.options.getPages(), query, this.options.currentPageId, !!this.options.createPage),
        command: ({ editor, range, props }) => {
          const id = props.create ? this.options.createPage?.(props.title) : props.id
          if (!id) return
          const after = editor.state.doc.resolve(range.to).nodeAfter
          const space = after?.isText && after.text?.startsWith(' ') ? [] : [{ type: 'text', text: ' ' }]
          editor
            .chain()
            .focus()
            .insertContentAt(range, [{ type: this.name, attrs: { pageId: id } }, ...space])
            .run()
        },
        render: () => {
          const push = (p: SuggestionProps<LinkTarget, LinkTarget>) =>
            onSuggest({ items: p.items, pick: p.command, rect: p.clientRect?.() ?? null })
          return {
            onStart: push,
            onUpdate: push,
            onKeyDown: ({ event }: SuggestionKeyDownProps) => onSuggestKey?.(event) ?? false,
            onExit: () => onSuggest(null),
          }
        },
      }),
    ]
  },
})

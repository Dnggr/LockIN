import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { Extension, type Editor } from '@tiptap/react'

export interface FindMatch { from: number; to: number }
export interface FindState { query: string; matches: FindMatch[]; index: number }

const NONE: FindState = { query: '', matches: [], index: 0 }

/** Every place the text is, ignoring case. A match may run through bold or a link, not from one paragraph into the next. */
export function findMatches(doc: PMNode, query: string): FindMatch[] {
  if (query === '') return []
  const re = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu')
  const out: FindMatch[] = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    // One character per inline node that is not text (a line break, a note link), so offsets are document positions.
    const text = node.textBetween(0, node.content.size, undefined, '\ufffc')
    for (const m of text.matchAll(re)) out.push({ from: pos + 1 + m.index, to: pos + 1 + m.index + m[0].length })
    return false
  })
  return out
}

interface FindMeta { query?: string; step?: 1 | -1 }

export const findKey = new PluginKey<FindState>('findInNote')

export const FindInNote = Extension.create({
  name: 'findInNote',
  addProseMirrorPlugins() {
    return [
      new Plugin<FindState>({
        key: findKey,
        state: {
          init: () => NONE,
          apply(tr, prev, _old, state) {
            const meta = tr.getMeta(findKey) as FindMeta | undefined
            const query = meta?.query ?? prev.query
            if (query === '') return NONE
            if (query !== prev.query) {
              const matches = findMatches(state.doc, query)
              // Start at the cursor, as other editors do.
              const next = matches.findIndex((m) => m.to >= state.selection.from)
              return { query, matches, index: Math.max(next, 0) }
            }
            const matches = tr.docChanged ? findMatches(state.doc, query) : prev.matches
            const n = matches.length
            if (n === 0) return { query, matches, index: 0 }
            return { query, matches, index: (Math.min(prev.index, n - 1) + (meta?.step ?? 0) + n) % n }
          },
        },
        props: {
          decorations(state) {
            const s = findKey.getState(state)
            if (!s || s.matches.length === 0) return null
            return DecorationSet.create(state.doc, s.matches.map((m, i) =>
              Decoration.inline(m.from, m.to, { class: i === s.index ? 'find-hit find-current' : 'find-hit' })))
          },
        },
      }),
    ]
  },
})

export const findState = (editor: Editor | null): FindState => (editor && findKey.getState(editor.state)) || NONE

/** The editor keeps no focus while the box is used, so the browser does not scroll to the match by itself. */
function showCurrent(editor: Editor): void {
  editor.view.dom.querySelector('.find-current')?.scrollIntoView?.({ block: 'center' })
}

export function setFindQuery(editor: Editor, query: string): void {
  editor.view.dispatch(editor.state.tr.setMeta(findKey, { query } satisfies FindMeta))
  showCurrent(editor)
}

export function stepFind(editor: Editor, step: 1 | -1): void {
  editor.view.dispatch(editor.state.tr.setMeta(findKey, { step } satisfies FindMeta))
  showCurrent(editor)
}

/** Ends the search with the found text selected, ready to be edited. */
export function closeFind(editor: Editor): void {
  const { matches, index } = findState(editor)
  const tr = editor.state.tr.setMeta(findKey, { query: '' } satisfies FindMeta)
  const m = matches[index]
  if (m) tr.setSelection(TextSelection.create(tr.doc, m.from, m.to))
  editor.view.dispatch(tr)
  if (editor.isEditable) editor.view.focus()
}

import { useEditorState, type Editor } from '@tiptap/react'
import { useEffect, useRef, useState } from 'react'
import { closeFind, findState, setFindQuery, stepFind } from './findInNote'

const btn = 'rounded px-2 py-1 text-sm hover:bg-neutral-200 disabled:opacity-40 dark:hover:bg-neutral-800'

export function FindBar({ editor, onClose }: { editor: Editor; onClose(): void }) {
  const [query, setQuery] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const { count, index } = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const s = findState(e)
      return { count: s.matches.length, index: s.index }
    },
  })
  useEffect(() => { input.current?.focus() }, [])

  const close = () => {
    closeFind(editor)
    onClose()
  }

  return (
    <div
      role="search"
      aria-label="Find in this note"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        close()
      }}
      className="sticky top-0 z-10 mb-2 flex items-center gap-1 border-b border-neutral-200 bg-white py-2 dark:border-neutral-800 dark:bg-neutral-950"
    >
      <input
        ref={input}
        aria-label="Find in this note"
        placeholder="Find in this note"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setFindQuery(editor, e.target.value) }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
          e.preventDefault()
          stepFind(editor, e.shiftKey ? -1 : 1)
        }}
        className="min-w-0 flex-1 rounded border border-neutral-300 bg-white px-2 py-1 text-sm dark:border-neutral-700 dark:bg-neutral-900"
      />
      <span role="status" className="min-w-16 text-center text-xs tabular-nums text-neutral-500">
        {query === '' ? '' : count === 0 ? 'Not found' : `${index + 1} of ${count}`}
      </span>
      <button type="button" aria-label="Previous match" disabled={count === 0} onClick={() => stepFind(editor, -1)} className={btn}>↑</button>
      <button type="button" aria-label="Next match" disabled={count === 0} onClick={() => stepFind(editor, 1)} className={btn}>↓</button>
      <button type="button" aria-label="Close find" onClick={close} className={btn}>×</button>
    </div>
  )
}

import { useEditorState, type Editor } from '@tiptap/react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { linkAt, openWebLink, setWebLink, toHref } from './webLink'

const btn = 'shrink-0 rounded px-2 py-1 hover:bg-neutral-200 dark:hover:bg-neutral-700'
const WIDTH = 320

/** Next to the link the cursor is in: open, change or remove it. With `adding`, the address box for a new one. */
export function LinkPopover({ editor, adding, onDone }: { editor: Editor; adding: boolean; onDone(): void }) {
  const at = useEditorState({
    editor,
    selector: ({ editor: e }) => (e.isEditable ? linkAt(e) : null),
  })
  const focused = useEditorState({ editor, selector: ({ editor: e }) => e.isFocused })
  const [editing, setEditing] = useState(false)
  const box = adding || editing
  const [value, setValue] = useState('')
  const [bad, setBad] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const open = box || (focused && at !== null)
  const pos = at?.from ?? editor.state.selection.from
  // A long link can wrap: below its last line.
  const end = at?.to ?? pos

  useEffect(() => {
    if (!box) return
    setValue(at?.href ?? '')
    setBad(false)
    input.current?.focus()
    // Only when the box opens: typing must not reset it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [box])

  // Below the line, kept inside the window, and following it when the page scrolls.
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const el = ref.current
      if (!el || end > editor.state.doc.content.size) return
      const c = editor.view.coordsAtPos(pos)
      el.style.left = `${Math.max(8, Math.min(c.left, window.innerWidth - el.offsetWidth - 8))}px`
      el.style.top = `${editor.view.coordsAtPos(end).bottom + 6}px`
    }
    place()
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  })

  if (!open) return null
  const close = () => {
    setEditing(false)
    onDone()
  }
  const save = () => {
    const href = toHref(value)
    if (!href) return setBad(true)
    setWebLink(editor, href, value)
    close()
  }
  return (
    <div
      ref={ref}
      role={box ? 'dialog' : 'group'}
      aria-label="Link"
      style={{ maxWidth: `min(${WIDTH}px, calc(100vw - 16px))` }}
      // The buttons must not take focus from the note, or the popover would close before the click lands.
      onMouseDown={(e) => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault() }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        close()
        editor.commands.focus()
      }}
      className="fixed z-20 flex items-center gap-1 rounded border border-neutral-200 bg-white p-1 text-sm shadow-lg dark:border-neutral-700 dark:bg-neutral-900"
    >
      {box ? (
        <>
          <input
            ref={input}
            aria-label="Link address"
            aria-invalid={bad}
            placeholder="example.com"
            inputMode="url"
            autoCapitalize="none"
            value={value}
            onChange={(e) => { setValue(e.target.value); setBad(false) }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
              e.preventDefault()
              save()
            }}
            className={`min-w-0 flex-1 rounded border bg-transparent px-2 py-1 ${bad ? 'border-red-500' : 'border-neutral-300 dark:border-neutral-700'}`}
          />
          <button type="button" onClick={save} className={btn}>Save</button>
          <button type="button" onClick={() => { close(); editor.commands.focus() }} className={btn}>Cancel</button>
        </>
      ) : (
        <>
          <button type="button" title={at!.href} onClick={() => openWebLink(at!.href)} disabled={toHref(at!.href) === null} className={`${btn} min-w-0 !shrink truncate text-blue-700 disabled:opacity-50 dark:text-blue-300`}>
            Open {at!.href.replace(/^(https?:\/\/(www\.)?|mailto:|tel:)/i, '')}
          </button>
          <button type="button" onClick={() => setEditing(true)} className={btn}>Edit</button>
          <button type="button" onClick={() => editor.chain().focus().extendMarkRange('link').unsetLink().run()} className={btn}>Remove</button>
        </>
      )}
    </div>
  )
}

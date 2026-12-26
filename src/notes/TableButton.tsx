import { useEditorState, type Editor } from '@tiptap/react'
import { useLayoutEffect, useRef, useState } from 'react'
import { Icon } from '../ui/icons'

type Chain = ReturnType<Editor['chain']>
const ACTIONS: [label: string, run: (c: Chain) => Chain][] = [
  ['Add row above', (c) => c.addRowBefore()],
  ['Add row below', (c) => c.addRowAfter()],
  ['Add column left', (c) => c.addColumnBefore()],
  ['Add column right', (c) => c.addColumnAfter()],
  ['Delete row', (c) => c.deleteRow()],
  ['Delete column', (c) => c.deleteColumn()],
  ['Delete table', (c) => c.deleteTable()],
]

/** Adds a table. With the cursor in one, it opens what can be done with that table. */
export function TableButton({ editor, disabled }: { editor: Editor | null; disabled: boolean }) {
  const inTable = useEditorState({ editor, selector: ({ editor: e }) => e?.isActive('table') ?? false }) ?? false
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)

  // The toolbar scrolls sideways and would cut a menu inside it off, so it is placed in the window.
  useLayoutEffect(() => {
    if (!open || !button.current || !menu.current) return
    const at = button.current.getBoundingClientRect()
    const el = menu.current
    el.style.left = `${Math.max(8, Math.min(at.left, window.innerWidth - el.offsetWidth - 8))}px`
    el.style.top = `${Math.max(8, Math.min(at.bottom + 4, window.innerHeight - el.offsetHeight - 8))}px`
    el.querySelector('button')?.focus()
  }, [open])

  const close = () => {
    // At once: the focus command waits for the next frame, and what is typed until then would be lost.
    editor?.view.focus()
    setOpen(false)
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault()
      e.stopPropagation()
      return close()
    }
    const items = [...menu.current!.querySelectorAll('button')]
    const i = items.indexOf(document.activeElement as HTMLButtonElement)
    const next = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: -1 }[e.key]
    if (next === undefined) return
    e.preventDefault()
    items.at(next % items.length)?.focus()
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label="Table"
        title={inTable ? 'Change this table' : 'Add a table'}
        aria-haspopup={inTable ? 'menu' : undefined}
        aria-expanded={inTable ? open : undefined}
        aria-pressed={inTable}
        disabled={disabled}
        // Keep the cursor in the note.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => (inTable ? setOpen(true) : editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run())}
        className={`shrink-0 rounded px-2 py-1 hover:bg-neutral-100 disabled:opacity-40 disabled:hover:bg-transparent dark:hover:bg-neutral-800 ${inTable ? 'bg-neutral-200 dark:bg-neutral-700' : ''}`}
      >
        <Icon name="table" className="h-4 w-4" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={close} />
          <div
            ref={menu}
            role="menu"
            aria-label="Table"
            onKeyDown={onKey}
            className="fx-menu fixed z-50 min-w-40 rounded-md border border-neutral-200 bg-white py-1 text-sm shadow-lg dark:border-neutral-700 dark:bg-neutral-900"
          >
            {ACTIONS.map(([label, run]) => (
              <button
                key={label}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false)
                  if (editor) run(editor.chain().focus()).run()
                }}
                className="block w-full px-3 py-1.5 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                {label}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  )
}

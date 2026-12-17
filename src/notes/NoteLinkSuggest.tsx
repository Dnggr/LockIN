import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { SuggestState } from './noteLink'

const MARGIN = 8
const WIDTH = 300

/**
 * The `[[` list, under the caret. It takes over Up, Down, Enter and Esc through `keyHandlerRef`
 * while it has rows; with none it is hidden and leaves the keys to the editor.
 */
export function NoteLinkSuggest({ state, keyHandlerRef }: { state: SuggestState | null; keyHandlerRef: RefObject<(e: KeyboardEvent) => boolean> }) {
  const [index, setIndex] = useState(0)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const items = state?.items ?? []

  // A new list starts at its first row.
  const key = items.map((i) => i.id).join(',')
  useEffect(() => setIndex(0), [key])

  keyHandlerRef.current = (e) => {
    if (!state || items.length === 0) return false
    if (e.key === 'ArrowDown') setIndex((i) => (i + 1) % items.length)
    else if (e.key === 'ArrowUp') setIndex((i) => (i - 1 + items.length) % items.length)
    else if (e.key === 'Enter' || e.key === 'Tab') state.pick(items[Math.min(index, items.length - 1)])
    else return false
    return true
  }

  // Under the caret, inside the viewport: pushed left to fit, above the caret when below has no room.
  useLayoutEffect(() => {
    if (!state?.rect || items.length === 0) return setPos(null)
    const w = Math.min(WIDTH, window.innerWidth - MARGIN * 2)
    const h = ref.current?.offsetHeight ?? 0
    const left = Math.max(MARGIN, Math.min(state.rect.left, window.innerWidth - w - MARGIN))
    const below = state.rect.bottom + 4
    const top = below + h > window.innerHeight - MARGIN && state.rect.top - h - 4 >= MARGIN ? state.rect.top - h - 4 : below
    setPos({ left, top })
  }, [state, items.length])

  useEffect(() => {
    ref.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [index, key])

  if (!state || items.length === 0) return null
  return createPortal(
    <div
      ref={ref}
      role="listbox"
      aria-label="Link to a note"
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, width: Math.min(WIDTH, window.innerWidth - MARGIN * 2), visibility: pos ? 'visible' : 'hidden' }}
      // The editor keeps focus: a mouse press must not move it.
      onMouseDown={(e) => e.preventDefault()}
      className="fx-menu fixed z-50 max-h-72 overflow-y-auto rounded-md border border-neutral-200 bg-white py-1 text-sm shadow-lg dark:border-neutral-700 dark:bg-neutral-900"
    >
      {items.map((it, i) => (
        <div
          key={it.id}
          role="option"
          aria-selected={i === index}
          onMouseEnter={() => setIndex(i)}
          onClick={() => state.pick(it)}
          className={`cursor-pointer truncate px-3 py-1.5 ${it.title ? '' : 'italic text-neutral-500'} ${i === index ? 'bg-neutral-100 dark:bg-neutral-800' : ''}`}
        >
          {it.create ? `Create “${it.title}”` : it.title || 'Untitled'}
        </div>
      ))}
    </div>,
    document.body,
  )
}

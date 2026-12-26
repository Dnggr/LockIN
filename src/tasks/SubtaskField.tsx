import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { useEffect, useId, useRef, useState } from 'react'
import { orderBetween } from '../notes/pageModel'
import { registerFlush } from '../sync/flushRegistry'
import { showToast } from '../ui/toast'
import { Check } from './TaskRow'
import { MAX_SUBTASKS, subtaskList, TITLE_MAX, type Subtask, type Subtasks } from './taskModel'

type OnPatch = (id: string, patch: Partial<Subtask> | null) => void

const input = 'min-w-0 flex-1 rounded border bg-transparent px-2 py-1.5'

/** Typed text is never lost: kept on blur, when the editor closes, when the page hides, and before a logout. */
function useKeep(keep: () => void) {
  const latest = useRef(keep)
  latest.current = keep
  useEffect(() => {
    const run = () => latest.current()
    const onVisibility = () => { if (document.visibilityState === 'hidden') run() }
    const unregister = registerFlush(run)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      unregister()
      document.removeEventListener('visibilitychange', onVisibility)
      run()
    }
  }, [])
}

function Item({ sub, canMove, onPatch, onNext }: { sub: Subtask & { id: string }; canMove: boolean; onPatch: OnPatch; onNext(): void }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: sub.id })
  // Null while it is not being changed: then it shows what is stored, also a change from another device.
  const [text, setTextState] = useState<string | null>(null)
  const typed = useRef<string | null>(null)
  const setText = (v: string | null) => { typed.current = v; setTextState(v) }

  const keep = () => {
    const title = typed.current?.trim()
    setText(null)
    if (title && title !== sub.title) onPatch(sub.id, { title })
  }
  useKeep(keep)
  const remove = () => {
    typed.current = null
    onPatch(sub.id, null)
    const { id, ...was } = sub
    showToast('Subtask deleted', { action: { label: 'Undo', run: () => onPatch(id, was) } })
  }

  return (
    <li
      ref={setNodeRef}
      style={{ transform: transform ? `translate3d(0, ${transform.y}px, 0)` : undefined, transition }}
      className={`flex items-center gap-2.5 ${isDragging ? 'relative z-10 rounded bg-neutral-100 shadow dark:bg-neutral-800' : ''}`}
    >
      <Check label={`Done: ${sub.title}`} checked={sub.done} onChange={(done) => onPatch(sub.id, { done })} />
      <input
        aria-label={`Subtask: ${sub.title}`}
        value={text ?? sub.title}
        maxLength={TITLE_MAX}
        onChange={(e) => setText(e.target.value)}
        onBlur={keep}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter') {
            e.preventDefault()
            onNext()
          } else if (e.key === 'Backspace' && (text ?? sub.title) === '') {
            e.preventDefault()
            remove()
            onNext()
          }
        }}
        className={`${input} border-transparent hover:border-neutral-300 focus:border-neutral-300 dark:hover:border-neutral-700 dark:focus:border-neutral-700 ${sub.done ? 'text-neutral-500 line-through' : ''}`}
      />
      <button
        type="button"
        aria-label={`Delete subtask: ${sub.title}`}
        onClick={remove}
        className="-ml-1.5 flex size-8 shrink-0 items-center justify-center rounded text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
      >
        ×
      </button>
      {canMove && (
        <button
          ref={setActivatorNodeRef}
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Move subtask: ${sub.title}`}
          title="Drag to move"
          // Only the handle takes the touch, at once: a swipe anywhere else still scrolls.
          className="-ml-2 flex size-8 shrink-0 cursor-grab touch-none items-center justify-center rounded text-neutral-500 hover:bg-neutral-100 active:cursor-grabbing dark:hover:bg-neutral-800"
        >
          <svg aria-hidden="true" viewBox="0 0 10 16" className="h-4 w-2.5" fill="currentColor">
            {[2, 8].flatMap((x) => [3, 8, 13].map((y) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.4" />))}
          </svg>
        </button>
      )}
    </li>
  )
}

/** The steps of a task: tick, change, move, delete, and a box that adds one per line. */
export function SubtaskField({ subtasks, onPatch }: { subtasks: Subtasks | undefined; onPatch: OnPatch }) {
  // The place just dropped at, until the store has it: without it the row would jump back for a moment.
  const [moved, setMoved] = useState<{ id: string; order: number } | null>(null)
  const stored = moved && subtasks?.[moved.id]
  if (moved && (!stored || stored.order === moved.order)) setMoved(null)
  const list = subtaskList({ subtasks: stored ? { ...subtasks, [moved.id]: { ...stored, order: moved.order } } : subtasks })
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const [dragging, setDragging] = useState(false)
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragging(false)
    const from = list.findIndex((s) => s.id === active.id)
    const to = list.findIndex((s) => s.id === over?.id)
    if (from < 0 || to < 0 || from === to) return
    const next = arrayMove(list, from, to)
    // Only the moved one is written, so a move on one device and a tick on another both stay.
    const order = orderBetween(next[to - 1]?.order ?? null, next[to + 1]?.order ?? null)
    setMoved({ id: list[from].id, order })
    onPatch(list[from].id, { order })
  }
  const label = useId()
  const box = useRef<HTMLInputElement>(null)
  const [draft, setDraftState] = useState('')
  const typed = useRef('')
  const setDraft = (v: string) => { typed.current = v; setDraftState(v) }
  // The list catches up a moment after a write: two quick adds must not get the same place.
  const last = useRef(0)
  const full = list.length >= MAX_SUBTASKS

  const add = (text: string) => {
    last.current = Math.max(last.current, list.at(-1)?.order ?? 0)
    const titles = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    for (const title of titles.slice(0, MAX_SUBTASKS - list.length)) onPatch(crypto.randomUUID(), { title: title.slice(0, TITLE_MAX), done: false, order: ++last.current })
  }
  const keep = () => {
    const text = typed.current
    if (text.trim() === '') return
    setDraft('')
    add(text)
  }
  useKeep(keep)

  return (
    <div role="group" aria-labelledby={label} className="text-sm">
      <span id={label}>
        Subtasks{list.length > 0 && <span className="text-neutral-500">{` ${list.filter((s) => s.done).length}/${list.length}`}</span>}
      </span>
      {list.length > 0 && (
        // Esc puts a moving one back; it must not close the task too.
        <div onKeyDown={(e) => { if (dragging && e.key === 'Escape') e.preventDefault() }}>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={() => setDragging(true)} onDragEnd={onDragEnd} onDragCancel={() => setDragging(false)}>
            <SortableContext items={list} strategy={verticalListSortingStrategy}>
              <ul className="mt-1">
                {list.map((s) => <Item key={s.id} sub={s} canMove={list.length > 1} onPatch={onPatch} onNext={() => box.current?.focus()} />)}
              </ul>
            </SortableContext>
          </DndContext>
        </div>
      )}
      {full ? <p className="mt-1 text-xs text-neutral-500">{`A task can have ${MAX_SUBTASKS} subtasks.`}</p> : (
        <div className="mt-1 flex">
          <input
            ref={box}
            aria-label="Add a subtask"
            placeholder="Add a subtask"
            value={draft}
            maxLength={TITLE_MAX}
            enterKeyHint="done"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={keep}
            onPaste={(e) => {
              // A copied list: one subtask per line.
              const text = e.clipboardData.getData('text')
              if (!/\S[^\S\n]*\r?\n\s*\S/.test(text)) return
              e.preventDefault()
              const before = typed.current
              setDraft('')
              add(before + text)
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
              e.preventDefault()
              keep()
            }}
            className={`${input} border-neutral-300 dark:border-neutral-700`}
          />
        </div>
      )}
    </div>
  )
}

import { useEffect, useId, useRef, useState } from 'react'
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

function Item({ sub, onPatch, onNext }: { sub: Subtask & { id: string }; onPatch: OnPatch; onNext(): void }) {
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
    <li className="flex items-center gap-2.5">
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
        className="flex size-8 shrink-0 items-center justify-center rounded text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
      >
        ×
      </button>
    </li>
  )
}

/** The steps of a task: tick, change, delete, and a box that adds one per line. */
export function SubtaskField({ subtasks, onPatch }: { subtasks: Subtasks | undefined; onPatch: OnPatch }) {
  const list = subtaskList({ subtasks })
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
        <ul className="mt-1">
          {list.map((s) => <Item key={s.id} sub={s} onPatch={onPatch} onNext={() => box.current?.focus()} />)}
        </ul>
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

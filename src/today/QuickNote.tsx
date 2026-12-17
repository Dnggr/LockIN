import { useEffect, useState } from 'react'
import { todayStr } from '../tasks/dates'
import { buildTree, MAX_TITLE_LENGTH, orderBetween } from '../notes/pageModel'
import { createPage } from '../notes/pagesRepo'
import { usePagesStore } from '../notes/pagesStore'
import { addTaskFromText } from '../tasks/addTaskFromText'
import { dayLabel } from '../tasks/TaskRow'

export const QUICK_NOTES_TITLE = 'Quick notes'

/**
 * R4: a new note titled with the text under the live root page `Quick notes`, made first if missing.
 * Neither write is awaited; the new root's id is known at once.
 */
export function addQuickNote(text: string): void {
  const { pages, ctx } = usePagesStore.getState()
  const roots = buildTree(pages)
  const root = roots.find((n) => n.page.parentId === null && n.page.title === QUICK_NOTES_TITLE)
  let parentId: string
  let lastChildOrder: number | null = null
  if (root) {
    parentId = root.page.id
    lastChildOrder = root.children[root.children.length - 1]?.page.order ?? null
  } else {
    const lastRoot = roots[roots.length - 1]?.page
    parentId = createPage(ctx(), { parentId: null, order: orderBetween(lastRoot?.order ?? null, null), title: QUICK_NOTES_TITLE })
  }
  createPage(ctx(), { parentId, order: orderBetween(lastChildOrder, null), title: text.slice(0, MAX_TITLE_LENGTH) })
}

/** Input labelled `Quick note`: Enter adds the text as a note and shows `Added to Quick notes` for 3 s. A leading `t ` makes it a task, as in the capture window (M10). */
export function QuickNote() {
  const [draft, setDraft] = useState('')
  // Counts adds; non-zero shows the note. Each add restarts the 3 s timer.
  const [added, setAdded] = useState(0)
  const [label, setLabel] = useState('Added to Quick notes')

  useEffect(() => {
    if (added === 0) return
    const t = setTimeout(() => setAdded(0), 3000)
    return () => clearTimeout(t)
  }, [added])

  const add = () => {
    const text = draft.trim()
    if (!text) return
    const task = /^t[ \t]+([\s\S]*)$/.exec(text)
    const rest = task?.[1].trim() ?? ''
    if (rest !== '') {
      const { date } = addTaskFromText(rest)
      setLabel(date ? `Added to Tasks \u00b7 ${dayLabel(date, todayStr())}` : 'Added to Tasks')
    } else {
      addQuickNote(text)
      setLabel('Added to Quick notes')
    }
    setDraft('')
    setAdded((n) => n + 1)
  }

  return (
    <div>
      <input
        aria-label="Quick note"
        placeholder='Quick note (start with "t " for a task)'
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            add()
          }
        }}
        className="block w-full rounded border border-neutral-300 bg-white px-3 py-2 dark:border-neutral-700 dark:bg-neutral-900"
      />
      <p aria-live="polite" className="mt-1 h-5 text-sm text-neutral-500">
        {added > 0 ? <span className="fx-toast">{label}</span> : ''}
      </p>
    </div>
  )
}

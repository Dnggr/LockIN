import { Plugin, PluginKey } from '@tiptap/pm/state'
import { EditorContent, Extension, useEditor, useEditorState, type JSONContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { TaskList } from '@tiptap/extension-task-list'
import { useEffect, useRef, useState } from 'react'
import { createTask } from '../tasks/tasksRepo'
import { useTasksStore } from '../tasks/tasksStore'
import { LinkedTask, MAKE_TASK } from './linkedTask'
import { contentBytes, NOTE_LIMIT_BYTES } from './pageModel'

type SizeState = 'ok' | 'near' | 'full'

/** Transactions carrying this meta replace the doc with stored content and bypass the size guard. */
const STORED_CONTENT = 'lockinStoredContent'

const EMPTY_DOC: JSONContent = { type: 'doc', content: [] }

/** '' is an empty note. Text that is not JSON is kept as a paragraph rather than dropped. */
export function parseContent(content: string): JSONContent {
  if (content === '') return EMPTY_DOC
  try {
    return JSON.parse(content) as JSONContent
  } catch {
    return { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: content }] }] }
  }
}

/** Growth up to this many positions from typing is cheap-checked; larger growth or a paste/drop is measured. */
const SMALL_GROWTH = 1000

interface GuardDeps {
  isFull: () => boolean
  onRejected: () => void
}

function sizeGuard({ isFull, onRejected }: GuardDeps) {
  return Extension.create({
    name: 'sizeGuard',
    addProseMirrorPlugins() {
      return [
        new Plugin({
          key: new PluginKey('sizeGuard'),
          filterTransaction: (tr) => {
            if (!tr.docChanged || tr.getMeta(STORED_CONTENT) || tr.getMeta(MAKE_TASK)) return true
            const growth = tr.doc.content.size - tr.before.content.size
            if (growth <= 0) return true
            const ui = tr.getMeta('uiEvent')
            const tooBig =
              ui !== 'paste' && ui !== 'drop' && growth <= SMALL_GROWTH
                ? isFull()
                : contentBytes(JSON.stringify(tr.doc.toJSON())) > NOTE_LIMIT_BYTES
            if (tooBig) onRejected()
            return !tooBig
          },
        }),
      ]
    },
  })
}

interface Props {
  /** The page this note is. Tasks made from its lines link back to it. */
  pageId: string
  /** Stored content. A new value replaces the editor's doc unless it already matches. */
  content: string
  /** Bumped on every remote apply, so an apply whose value equals the previous prop still reaches the editor. */
  revision?: number
  onChange: (json: string) => void
  sizeState: SizeState
}

export function NoteEditor({ pageId, content, revision = 0, onChange, sizeState }: Props) {
  // A change was refused for size: show the full banner until the next accepted change.
  const [rejected, setRejected] = useState(false)
  const fullRef = useRef(sizeState === 'full')
  fullRef.current = sizeState === 'full'
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: { openOnClick: false } }),
      TaskList,
      LinkedTask.configure({
        nested: true,
        // Not awaited: the id is known at once and the write is queued. No user (store stopped): no task.
        createTask: (title) =>
          useTasksStore.getState().uid === null ? null : createTask(useTasksStore.getState().ctx(), { title, pageId }),
      }),
      sizeGuard({ isFull: () => fullRef.current, onRejected: () => setRejected(true) }),
    ],
    content: parseContent(content),
    editorProps: { attributes: { class: 'prose-lockin min-h-[50vh] outline-none' } },
    onUpdate: ({ editor: e }) => {
      setRejected(false)
      onChangeRef.current(JSON.stringify(e.getJSON()))
    },
  })

  const canMakeTask = useEditorState({
    editor,
    selector: ({ editor: e }) => (e ? e.isFocused && e.can().makeTask() : false),
  })

  useEffect(() => {
    if (!editor || content === JSON.stringify(editor.getJSON())) return
    editor.chain().setMeta(STORED_CONTENT, true).setContent(parseContent(content), { emitUpdate: false }).run()
  }, [editor, content, revision])

  return (
    <div>
      {(sizeState === 'full' || rejected) && (
        <p role="status" className="mb-2 rounded bg-red-900/40 px-3 py-2 text-sm text-red-200">
          Note is full (500 KB). New text will not be added.
        </p>
      )}
      {sizeState === 'near' && !rejected && (
        <p role="status" className="mb-2 rounded bg-yellow-900/40 px-3 py-2 text-sm text-yellow-200">
          This note is close to the 500 KB limit.
        </p>
      )}
      <div className="mb-2 flex gap-1 border-b border-neutral-200 pb-1 dark:border-neutral-800">
        <button
          type="button"
          title="Make task (Ctrl+Shift+T)"
          disabled={!canMakeTask}
          // Keep the editor focused, or the button would disable itself before the click lands.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => editor?.commands.makeTask()}
          className="rounded px-2 py-1 text-sm hover:bg-neutral-100 disabled:opacity-40 disabled:hover:bg-transparent dark:hover:bg-neutral-800"
        >
          Make task
        </button>
      </div>
      <EditorContent editor={editor} />
    </div>
  )
}

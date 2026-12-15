import { Plugin, PluginKey } from '@tiptap/pm/state'
import { EditorContent, Extension, useEditor, type JSONContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { TaskItem } from '@tiptap/extension-task-item'
import { TaskList } from '@tiptap/extension-task-list'
import { useEffect, useRef } from 'react'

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

function sizeGuard(isFull: () => boolean) {
  return Extension.create({
    name: 'sizeGuard',
    addProseMirrorPlugins() {
      return [
        new Plugin({
          key: new PluginKey('sizeGuard'),
          filterTransaction: (tr) =>
            !(isFull() && tr.docChanged && !tr.getMeta(STORED_CONTENT) && tr.doc.content.size > tr.before.content.size),
        }),
      ]
    },
  })
}

interface Props {
  /** Stored content. A new value replaces the editor's doc unless it already matches. */
  content: string
  onChange: (json: string) => void
  sizeState: SizeState
}

export function NoteEditor({ content, onChange, sizeState }: Props) {
  const fullRef = useRef(sizeState === 'full')
  fullRef.current = sizeState === 'full'
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: { openOnClick: false } }),
      TaskList,
      TaskItem.configure({ nested: true }),
      sizeGuard(() => fullRef.current),
    ],
    content: parseContent(content),
    editorProps: { attributes: { class: 'prose-lockin min-h-[50vh] outline-none' } },
    onUpdate: ({ editor: e }) => onChangeRef.current(JSON.stringify(e.getJSON())),
  })

  useEffect(() => {
    if (!editor || content === JSON.stringify(editor.getJSON())) return
    editor.chain().setMeta(STORED_CONTENT, true).setContent(parseContent(content), { emitUpdate: false }).run()
  }, [editor, content])

  return (
    <div>
      {sizeState === 'full' && (
        <p role="status" className="mb-2 rounded bg-red-900/40 px-3 py-2 text-sm text-red-200">
          Note is full (500 KB). New text will not be added.
        </p>
      )}
      {sizeState === 'near' && (
        <p role="status" className="mb-2 rounded bg-yellow-900/40 px-3 py-2 text-sm text-yellow-200">
          This note is close to the 500 KB limit.
        </p>
      )}
      <EditorContent editor={editor} />
    </div>
  )
}

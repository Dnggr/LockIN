import { Plugin, PluginKey } from '@tiptap/pm/state'
import { EditorContent, Extension, useEditor, useEditorState, type Editor, type JSONContent } from '@tiptap/react'
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { createTask } from '../tasks/tasksRepo'
import { useTasksStore } from '../tasks/tasksStore'
import { MAKE_TASK } from './linkedTask'
import { createRootPage } from './newPage'
import { hasUnknownContent, NEWER_NOTE_NOTICE, noteExtensions } from './noteExtensions'
import { getPlatform } from '../platform'
import { Icon } from '../ui/icons'
import { FindBar } from './FindBar'
import { FindInNote } from './findInNote'
import { addImages, pictures } from './addImages'
import { LinkPopover } from './LinkPopover'
import { openWebLink } from './webLink'
import { NoteLinkSuggest } from './NoteLinkSuggest'
import { TableButton } from './TableButton'
import type { SuggestState } from './noteLink'
import { usePagesStore } from './pagesStore'
import { contentBytes, NOTE_LIMIT_BYTES } from './pageModel'

type SizeState = 'ok' | 'near' | 'full'

/** Transactions carrying this meta replace the doc with stored content and bypass the size guard. */
const STORED_CONTENT = 'lockinStoredContent'

/** With its one empty line: the editor cannot undo back to a doc that has none. */
const EMPTY_DOC: JSONContent = { type: 'doc', content: [{ type: 'paragraph' }] }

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

type ChainT = ReturnType<Editor['chain']>
const FORMATS: { label: string; glyph: string; key: 'heading' | 'bold' | 'italic' | 'bullet' | 'ordered' | 'check' | 'quote'; cls?: string; run: (c: ChainT, active: boolean) => void }[] = [
  { label: 'Heading', glyph: 'H', key: 'heading', cls: 'font-bold', run: (c, on) => (on ? c.setParagraph() : c.setHeading({ level: 2 })).run() },
  { label: 'Bold', glyph: 'B', key: 'bold', cls: 'font-bold', run: (c) => c.toggleBold().run() },
  { label: 'Italic', glyph: 'I', key: 'italic', cls: 'italic', run: (c) => c.toggleItalic().run() },
  { label: 'Bulleted list', glyph: '•', key: 'bullet', run: (c) => c.toggleBulletList().run() },
  { label: 'Numbered list', glyph: '1.', key: 'ordered', run: (c) => c.toggleOrderedList().run() },
  { label: 'Checklist', glyph: '☐', key: 'check', run: (c) => c.toggleTaskList().run() },
  { label: 'Quote', glyph: '❝', key: 'quote', run: (c) => c.toggleBlockquote().run() },
]

interface Props {
  /** The page this note is. Tasks made from its lines link back to it. */
  pageId: string
  /** Stored content. A new value replaces the editor's doc unless it already matches. */
  content: string
  /** Bumped on every remote apply, so an apply whose value equals the previous prop still reaches the editor. */
  revision?: number
  onChange: (json: string) => void
  sizeState: SizeState
  /** Filled with the editor, so the title can hand focus to the body. */
  editorRef?: RefObject<Editor | null>
  /** Shown but not editable (a note in Trash). */
  readOnly?: boolean
}

export function NoteEditor({ pageId, content, revision = 0, onChange, sizeState, editorRef, readOnly = false }: Props) {
  // A change was refused for size: show the full banner until the next accepted change.
  const [rejected, setRejected] = useState(false)
  const fullRef = useRef(sizeState === 'full')
  fullRef.current = sizeState === 'full'
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  // A browser has its own find; the desktop and phone apps have none.
  const [finding, setFinding] = useState(false)
  const [addingLink, setAddingLink] = useState(false)
  useEffect(() => {
    if (getPlatform() === 'web') return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'f') return
      if (document.querySelector('[aria-modal="true"]')) return
      e.preventDefault()
      setFinding(true)
      findRef.current?.querySelector('input')?.select()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const fileRef = useRef<HTMLInputElement>(null)
  const findRef = useRef<HTMLDivElement>(null)

  // The `[[` list: the editor reports it, the list component owns the highlighted row and the keys.
  const [suggest, setSuggest] = useState<SuggestState | null>(null)
  const suggestKeyRef = useRef<(e: KeyboardEvent) => boolean>(() => false)

  // Content this version cannot read: shown read-only and never saved (see hasUnknownContent).
  const unreadable = useMemo(() => hasUnknownContent(content), [content])
  const unreadableRef = useRef(unreadable)
  unreadableRef.current = unreadable

  const editorNow = useRef<Editor | null>(null)
  const editor = useEditor({
    editable: !unreadable && !readOnly,
    extensions: [
      ...noteExtensions({
        placeholder: 'Start writing…',
        // Not awaited: the id is known at once and the write is queued. No user (store stopped): no task.
        createTask: (title) =>
          useTasksStore.getState().uid === null ? null : createTask(useTasksStore.getState().ctx(), { title, pageId }),
        link: {
          currentPageId: pageId,
          getPages: () => usePagesStore.getState().pages,
          createPage: (title) => createRootPage(title),
          onSuggest: (s) => setSuggest(s),
          onSuggestKey: (e) => suggestKeyRef.current(e),
        },
      }),
      FindInNote,
      sizeGuard({ isFull: () => fullRef.current, onRejected: () => setRejected(true) }),
    ],
    content: parseContent(content),
    editorProps: {
      attributes: { class: 'prose-lockin min-h-[50vh] outline-none' },
      handlePaste: (_view, e) => {
        const files = pictures(e.clipboardData)
        if (files.length === 0 || !editorNow.current) return false
        void addImages(editorNow.current, files)
        return true
      },
      handleDrop: (view, e, _slice, moved) => {
        const files = moved ? [] : pictures(e.dataTransfer)
        if (files.length === 0 || !editorNow.current) return false
        void addImages(editorNow.current, files, view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos)
        return true
      },
      // A plain click places the cursor, which shows the link's own buttons.
      handleClick: (_view, _pos, e) => {
        if (!e.ctrlKey && !e.metaKey) return false
        const href = (e.target as Element | null)?.closest?.('a:not([data-note-link-anchor], [data-task-link])')?.getAttribute('href')
        return href ? openWebLink(href) : false
      },
    },
    onUpdate: ({ editor: e }) => {
      if (unreadableRef.current) return
      setRejected(false)
      onChangeRef.current(JSON.stringify(e.getJSON()))
    },
  })

  editorNow.current = editor

  useEffect(() => {
    if (!editorRef) return
    editorRef.current = editor
    return () => {
      editorRef.current = null
    }
  }, [editor, editorRef])

  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      heading: e?.isActive('heading') ?? false,
      bold: e?.isActive('bold') ?? false,
      italic: e?.isActive('italic') ?? false,
      bullet: e?.isActive('bulletList') ?? false,
      ordered: e?.isActive('orderedList') ?? false,
      check: e?.isActive('taskList') ?? false,
      quote: e?.isActive('blockquote') ?? false,
    }),
  })

  const can = useEditorState({
    editor,
    selector: ({ editor: e }) => ({ undo: e?.can().undo() ?? false, redo: e?.can().redo() ?? false }),
  })

  const canMakeTask = useEditorState({
    editor,
    selector: ({ editor: e }) => (e ? e.isFocused && e.can().makeTask() : false),
  })

  useEffect(() => {
    if (!editor) return
    if (editor.isEditable === (unreadable || readOnly)) editor.setEditable(!unreadable && !readOnly, false)
    if (unreadable) return // keep what is shown; the stored note is left alone
    // An empty note is stored as ''. Setting what is there already would be a step to undo.
    if ((content || JSON.stringify(EMPTY_DOC)) === JSON.stringify(editor.getJSON())) return
    editor.chain().setMeta(STORED_CONTENT, true).setContent(parseContent(content), { emitUpdate: false }).run()
  }, [editor, content, revision, unreadable, readOnly])

  return (
    <div>
      {unreadable && (
        <p role="status" className="mb-2 rounded bg-yellow-900/40 px-3 py-2 text-sm text-yellow-200">{NEWER_NOTE_NOTICE}</p>
      )}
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
      <div className="no-scrollbar mb-2 flex gap-1 overflow-x-auto border-b border-neutral-200 px-0.5 pt-0.5 pb-1 dark:border-neutral-800">
        <button
          type="button"
          title="Make task (Ctrl+Shift+T)"
          disabled={!canMakeTask || unreadable || readOnly}
          // Keep the editor focused, or the button would disable itself before the click lands.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => editor?.commands.makeTask()}
          className="shrink-0 whitespace-nowrap rounded px-2 py-1 text-sm hover:bg-neutral-100 disabled:opacity-40 disabled:hover:bg-transparent dark:hover:bg-neutral-800"
        >
          Make task
        </button>
        {FORMATS.map((f) => (
          <button
            key={f.label}
            type="button"
            aria-label={f.label}
            title={f.label}
            aria-pressed={active[f.key]}
            disabled={unreadable || readOnly}
            // Keep the selection in the editor.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => f.run(editor!.chain().focus(), active[f.key])}
            className={`shrink-0 rounded px-2 py-1 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800 ${f.cls ?? ''} ${
              active[f.key] ? 'bg-neutral-200 dark:bg-neutral-700' : ''
            }`}
          >
            {f.glyph}
          </button>
        ))}
        <button
          type="button"
          aria-label="Link"
          title="Link to a website"
          disabled={unreadable || readOnly}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setAddingLink(true)}
          className="shrink-0 rounded px-2 py-1 hover:bg-neutral-100 disabled:opacity-40 disabled:hover:bg-transparent dark:hover:bg-neutral-800"
        >
          <Icon name="link" className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label="Picture"
          title="Add a picture (or paste one, or drop it on the note)"
          disabled={unreadable || readOnly}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => fileRef.current?.click()}
          className="shrink-0 rounded px-2 py-1 hover:bg-neutral-100 disabled:opacity-40 disabled:hover:bg-transparent dark:hover:bg-neutral-800"
        >
          <Icon name="image" className="h-4 w-4" />
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          aria-label="Choose pictures"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])]
            e.target.value = '' // the same file can be chosen again
            if (editor && files.length > 0) void addImages(editor, files)
          }}
        />
        <TableButton editor={editor} disabled={unreadable || readOnly} />
        {/* A phone keyboard has no Ctrl+Z. */}
        {(['undo', 'redo'] as const).map((k) => (
          <button
            key={k}
            type="button"
            aria-label={k === 'undo' ? 'Undo' : 'Redo'}
            title={k === 'undo' ? 'Undo' : 'Redo'}
            disabled={!can[k] || unreadable || readOnly}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor?.chain().focus()[k]().run()}
            className="shrink-0 rounded px-2 py-1 hover:bg-neutral-100 disabled:opacity-40 disabled:hover:bg-transparent dark:hover:bg-neutral-800"
          >
            <Icon name={k} className="h-4 w-4" />
          </button>
        ))}
        <button
          type="button"
          aria-label="Find in this note"
          title={getPlatform() === 'web' ? 'Find in this note' : 'Find in this note (Ctrl+F)'}
          onClick={() => setFinding(true)}
          className="shrink-0 rounded px-2 py-1 hover:bg-neutral-100 dark:hover:bg-neutral-800"
        >
          <Icon name="search" className="h-4 w-4" />
        </button>
      </div>
      {finding && editor && <div ref={findRef} className="contents"><FindBar editor={editor} onClose={() => setFinding(false)} /></div>}
      <EditorContent editor={editor} />
      {editor && <LinkPopover editor={editor} adding={addingLink} onDone={() => setAddingLink(false)} />}
      <NoteLinkSuggest state={suggest} keyHandlerRef={suggestKeyRef} />
    </div>
  )
}

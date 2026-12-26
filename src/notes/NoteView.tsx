import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Selection } from '@tiptap/pm/state'
import type { Editor } from '@tiptap/react'
import { Link } from 'react-router'
import { backlinksTo } from './backlinks'
import { autosaver } from './autosaverInstance'
import { setLiveTitle } from './liveTitles'
import { clearNoteFocus, useNoteFocus } from './noteFocus'
import { NoteEditor } from './NoteEditor'
import { hasUnknownContent } from './noteExtensions'
import { contentBytes, MAX_TITLE_LENGTH, sizeState } from './pageModel'
import { restorePage } from './pagesRepo'
import { usePagesStore } from './pagesStore'
import { shareNote } from './shareNote'
import { getPlatform } from '../platform'

function Backlinks({ pageId }: { pageId: string }) {
  const pages = usePagesStore((s) => s.pages)
  const links = useMemo(() => backlinksTo(pages, pageId), [pages, pageId])
  if (links.length === 0) return null
  return (
    <section aria-labelledby="backlinks-h" className="mt-10 border-t border-neutral-200 pt-4 dark:border-neutral-800">
      <h2 id="backlinks-h" className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">Linked from</h2>
      <ul className="space-y-1 text-sm">
        {links.map((p) => (
          <li key={p.id}>
            <Link to={`/page/${p.id}`} className={`rounded text-blue-700 hover:underline dark:text-blue-300 ${p.title ? '' : 'italic'}`}>
              {p.title || 'Untitled'}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function NoteView({ pageId }: { pageId: string }) {
  const exists = usePagesStore((s) => s.pages.some((p) => p.id === pageId))
  if (!exists) return null
  // Keyed: a new page gets fresh state and the old one is closed on unmount.
  return <OpenNote key={pageId} pageId={pageId} />
}

function OpenNote({ pageId }: { pageId: string }) {
  // Strings, not the page object: metadata-only snapshots create new objects.
  const storedTitle = usePagesStore((s) => s.pages.find((p) => p.id === pageId)?.title ?? '')
  const storedContent = usePagesStore((s) => s.pages.find((p) => p.id === pageId)?.content ?? '')
  const trashed = usePagesStore((s) => (s.pages.find((p) => p.id === pageId)?.deletedAt ?? null) !== null)

  const [title, setTitle] = useState(storedTitle)
  // Content handed to the editor: initial or remote. Local typing does not change it.
  // rev makes every remote apply reach the editor, even one equal to the previous value.
  const [editorContent, setEditorContent] = useState({ value: storedContent, rev: 0 })
  const [size, setSize] = useState(() => sizeState(contentBytes(storedContent)))
  // Latest of both fields: savePage writes both, so neither may be stale.
  const editorRef = useRef<Editor | null>(null)
  const latest = useRef({ title: storedTitle, content: storedContent })

  useEffect(() => {
    const cur = latest.current
    if (cur.title === storedTitle && cur.content === storedContent) return
    if (autosaver.isDirty(pageId)) return // keep local text; the remote one is in its device's history
    // Saved local text is about to be replaced by another device's: put it in history first.
    if (cur.content !== storedContent) autosaver.checkpoint(pageId)
    latest.current = { title: storedTitle, content: storedContent }
    setTitle(storedTitle)
    setEditorContent((c) => ({ value: storedContent, rev: c.rev + 1 }))
    setSize(sizeState(contentBytes(storedContent)))
  }, [pageId, storedTitle, storedContent])

  useEffect(() => () => autosaver.close(pageId), [pageId])

  // A page that was just created (or the journal) takes focus, so typing goes into it, not into shortcuts.
  const titleRef = useRef<HTMLTextAreaElement>(null)
  const focusReq = useNoteFocus((s) => s.pending)
  useEffect(() => {
    if (focusReq?.id !== pageId) return
    if (focusReq.target === 'title') titleRef.current?.focus()
    else {
      const view = editorRef.current?.view
      if (!view) return
      // Synchronous, like the title's Enter: TipTap's focus() defers and early keystrokes would be lost.
      view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)))
      view.focus()
    }
    clearNoteFocus()
  }, [focusReq, pageId])

  // A note this version cannot read is never saved, so its title is locked too (a save writes both fields).
  const locked = useMemo(() => hasUnknownContent(storedContent), [storedContent])

  // The title wraps instead of hiding its end: it grows with its text.
  useLayoutEffect(() => {
    const el = titleRef.current
    if (!el) return
    const fit = () => {
      el.style.height = 'auto'
      if (el.scrollHeight > 0) el.style.height = `${el.scrollHeight}px`
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [title])

  const onTitle = (raw: string) => {
    if (locked || trashed) return
    const t = raw.replace(/\s*[\r\n]+\s*/g, ' ')
    setTitle(t)
    setLiveTitle(pageId, t)
    latest.current = { ...latest.current, title: t }
    autosaver.change(pageId, t, latest.current.content)
  }

  const onContent = (json: string) => {
    latest.current = { ...latest.current, content: json }
    setSize(sizeState(contentBytes(json)))
    autosaver.change(pageId, latest.current.title, json)
  }

  const restore = () => {
    const { ctx, pages } = usePagesStore.getState()
    restorePage(ctx(), pages, pageId)
  }

  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      {trashed && (
        <div
          role="status"
          className="mb-4 flex items-center justify-between rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200"
        >
          <span>This page is in Trash.</span>
          <button type="button" onClick={restore} className="rounded px-2 py-1 font-medium hover:bg-amber-100 dark:hover:bg-amber-900">
            Restore
          </button>
        </div>
      )}
      {/* Phone: the title has the whole width, with Copy and History above it. */}
      <div className="mb-4 flex flex-wrap items-start justify-end gap-1 md:flex-nowrap">
        <textarea
          ref={titleRef}
          rows={1}
          aria-label="Title"
          className="order-last min-w-0 basis-full resize-none overflow-hidden bg-transparent text-2xl md:order-none md:flex-1 md:text-3xl font-bold outline-none"
          placeholder="Untitled"
          maxLength={MAX_TITLE_LENGTH}
          value={title}
          readOnly={locked || trashed}
          onChange={(e) => onTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229 || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return
            const t = e.currentTarget
            const atEnd = t.selectionStart === t.value.length && t.selectionEnd === t.value.length
            if (e.key === 'Enter' || (e.key === 'ArrowDown' && atEnd)) {
              e.preventDefault()
              // Synchronous: TipTap's focus() defers, and the next keystroke would still land in the title.
              const view = editorRef.current?.view
              if (!view) return
              view.dispatch(view.state.tr.setSelection(Selection.atStart(view.state.doc)))
              view.focus()
            }
          }}
        />
        <button
          type="button"
          title={getPlatform() === 'android' ? undefined : 'Copy this note as Markdown text'}
          onClick={() => void shareNote(latest.current.title, latest.current.content)}
          className="-mt-3 shrink-0 rounded px-2 py-1 text-sm md:mt-2 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
        >
          {getPlatform() === 'android' ? 'Share' : 'Copy'}
        </button>
        <Link
          to={`/page/${pageId}/history`}
          className="-mt-3 shrink-0 rounded px-2 py-1 text-sm md:mt-2 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
        >
          History
        </Link>
      </div>
      <NoteEditor pageId={pageId} content={editorContent.value} revision={editorContent.rev} onChange={onContent} sizeState={size} editorRef={editorRef} readOnly={trashed} />
      <Backlinks pageId={pageId} />
    </div>
  )
}

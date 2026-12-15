import { useEffect, useRef, useState } from 'react'
import { autosaver } from './autosaverInstance'
import { NoteEditor } from './NoteEditor'
import { contentBytes, sizeState } from './pageModel'
import { usePagesStore } from './pagesStore'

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

  const [title, setTitle] = useState(storedTitle)
  // Content handed to the editor: initial or remote. Local typing does not change it.
  // rev makes every remote apply reach the editor, even one equal to the previous value.
  const [editorContent, setEditorContent] = useState({ value: storedContent, rev: 0 })
  const [size, setSize] = useState(() => sizeState(contentBytes(storedContent)))
  // Latest of both fields: savePage writes both, so neither may be stale.
  const latest = useRef({ title: storedTitle, content: storedContent })

  useEffect(() => {
    const cur = latest.current
    if (cur.title === storedTitle && cur.content === storedContent) return
    if (autosaver.isDirty(pageId)) return // keep local text; the remote one is in its device's history
    latest.current = { title: storedTitle, content: storedContent }
    setTitle(storedTitle)
    setEditorContent((c) => ({ value: storedContent, rev: c.rev + 1 }))
    setSize(sizeState(contentBytes(storedContent)))
  }, [pageId, storedTitle, storedContent])

  useEffect(() => () => autosaver.close(pageId), [pageId])

  const onTitle = (t: string) => {
    setTitle(t)
    latest.current = { ...latest.current, title: t }
    autosaver.change(pageId, t, latest.current.content)
  }

  const onContent = (json: string) => {
    latest.current = { ...latest.current, content: json }
    setSize(sizeState(contentBytes(json)))
    autosaver.change(pageId, latest.current.title, json)
  }

  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <input
        aria-label="Title"
        className="mb-4 w-full bg-transparent text-3xl font-bold outline-none"
        placeholder="Untitled"
        value={title}
        onChange={(e) => onTitle(e.target.value)}
      />
      <NoteEditor content={editorContent.value} revision={editorContent.rev} onChange={onContent} sizeState={size} />
    </div>
  )
}

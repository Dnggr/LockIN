import { EditorContent, useEditor } from '@tiptap/react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { getDeviceName } from '../platform'
import { autosaver } from './autosaverInstance'
import { hasUnknownContent, NEWER_NOTE_NOTICE, noteExtensions } from './noteExtensions'
import { InertNoteLinks } from './NoteLinkView'
import { parseContent } from './NoteEditor'
import type { TitleOf } from './searchModel'
import { savePage } from './pagesRepo'
import { usePagesStore } from './pagesStore'
import { listVersions, saveVersion, type Version } from './versionsRepo'
import { versionSummary } from './versionSummary'

const btn = 'rounded border border-neutral-300 px-3 py-1 text-sm hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** `Mon D, h:mm AM/PM`, built by hand so ICU spacing differences cannot change the copy. */
export function formatSavedAt(ms: number): string {
  const d = new Date(ms)
  const h = d.getHours()
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

const label = (v: Version) => `${v.deviceName || 'Unknown device'} · ${formatSavedAt(v.savedAt)}`

function Preview({ content }: { content: string }) {
  const editor = useEditor({
    editable: false,
    extensions: noteExtensions({ createTask: () => null }),
    content: parseContent(content),
    editorProps: { attributes: { class: 'prose-lockin outline-none' } },
  })
  useEffect(() => {
    editor?.commands.setContent(parseContent(content), { emitUpdate: false })
  }, [editor, content])
  return <InertNoteLinks.Provider value><EditorContent editor={editor} /></InertNoteLinks.Provider>
}

function sameDoc(a: string, b: string | undefined): boolean {
  if (b === undefined) return false
  if (a === b) return true
  try { return JSON.stringify(JSON.parse(a)) === JSON.stringify(JSON.parse(b)) } catch { return false }
}

function VersionHistory({ id }: { id: string }) {
  const navigate = useNavigate()
  const title = usePagesStore((s) => s.pages.find((p) => p.id === id)?.title ?? '')
  const gone = usePagesStore((s) => s.loaded && s.serverSynced && !s.pages.some((p) => p.id === id && p.deletedAt === null))
  const allPages = usePagesStore((s) => s.pages)
  const [versions, setVersions] = useState<Version[] | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)

  useEffect(() => {
    if (gone) return // nothing to read for a note that no longer exists
    let live = true
    listVersions(usePagesStore.getState().ctx(), id).then(
      (v) => { if (live) { setVersions(v); setSelected(v[0]?.id ?? null) } },
      () => { if (live) setVersions([]) }, // offline with nothing cached
    )
    return () => { live = false }
  }, [id, gone])

  const current = versions?.find((v) => v.id === selected) ?? null

  // One line per copy, saying what changed from the copy before it. Links show their target's current title.
  const summaries = useMemo(() => {
    if (!versions) return []
    const titles = new Map(allPages.map((p) => [p.id, p]))
    const titleOf: TitleOf = (pid) => {
      const p = titles.get(pid)
      return p && p.deletedAt === null ? p.title || 'Untitled' : null
    }
    return versions.map((v, i) => versionSummary(v.content, versions[i + 1]?.content, titleOf))
  }, [versions, allPages])

  const restore = () => {
    if (!current) return
    const { ctx, pages } = usePagesStore.getState()
    // Typing not yet saved is the text being replaced: keep it as the copy.
    const before = autosaver.pendingContent(id) ?? pages.find((p) => p.id === id)?.content ?? ''
    autosaver.flush()
    if (!sameDoc(before, versions?.[0]?.content)) saveVersion(ctx(), id, before, getDeviceName())
    savePage(ctx(), id, { content: current.content })
    navigate(`/page/${id}`)
  }

  if (gone) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-8">
        <h1 className="mb-4 text-2xl font-bold">Version history</h1>
        <p className="mb-4 text-neutral-500">This note no longer exists.</p>
        <Link to="/notes" className={btn}>Back to notes</Link>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Version history</h1>
        <Link to={`/page/${id}`} className={btn}>Back to note</Link>
      </div>
      {title && <p className="mb-4 truncate text-sm text-neutral-500">{title}</p>}
      {versions === null ? (
        <p className="text-neutral-500">Loading…</p>
      ) : versions.length === 0 ? (
        <p className="text-neutral-500">No saved versions yet. A copy is saved each time you close the note after editing.</p>
      ) : (
        <div className="flex flex-col gap-4 md:flex-row">
          <ul aria-label="Saved versions" className="flex shrink-0 flex-col gap-1 md:w-56">
            {versions.map((v, i) => (
              <li key={v.id}>
                <button
                  type="button"
                  aria-current={v.id === selected}
                  onClick={() => { setSelected(v.id); setAsking(false) }}
                  className={`w-full rounded px-2 py-1.5 text-left text-sm ${v.id === selected ? 'bg-neutral-200 font-medium dark:bg-neutral-800' : 'hover:bg-neutral-100 dark:hover:bg-neutral-800/60'}`}
                >
                  <span className="block">{label(v)}</span>{' '}
                  <span className="block truncate text-xs font-normal text-neutral-500 dark:text-neutral-400">{summaries[i]}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="min-w-0 flex-1">
            <div className="mb-3 flex items-center gap-2 text-sm">
              {asking ? (
                <>
                  <span>Replace the current text with this version?</span>
                  <button type="button" onClick={restore} className={`${btn} text-red-600`}>Replace</button>
                  <button type="button" onClick={() => setAsking(false)} className={btn}>Cancel</button>
                </>
              ) : (
                <button type="button" disabled={current ? hasUnknownContent(current.content) : false} onClick={() => setAsking(true)} className={`${btn} disabled:opacity-40`}>Restore this version</button>
              )}
            </div>
            <div className="rounded border border-neutral-200 p-4 dark:border-neutral-800">
              {current && hasUnknownContent(current.content) && (
                <p role="status" className="mb-2 rounded bg-yellow-900/40 px-3 py-2 text-sm text-yellow-200">{NEWER_NOTE_NOTICE}</p>
              )}
              {current && <Preview content={current.content} />}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/** Keyed by id: opening another note's history starts from clean state, so Restore cannot use a stale list. */
export function VersionHistoryView() {
  const { id = '' } = useParams()
  return <VersionHistory key={id} id={id} />
}

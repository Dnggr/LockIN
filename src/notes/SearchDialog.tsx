import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { usePagesStore } from './pagesStore'
import { searchPages, type SearchHit } from './searchModel'

const RECENT = 8

export function SearchDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const pages = usePagesStore((s) => s.pages)
  const ready = usePagesStore((s) => s.loaded && s.serverSynced)
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const returnTo = useRef<Element | null>(null)

  useEffect(() => {
    if (!open) return
    returnTo.current = document.activeElement
    setQuery('')
    setSelected(0)
    inputRef.current?.focus()
    return () => {
      const el = returnTo.current
      if (el instanceof HTMLElement && el.isConnected) el.focus()
    }
  }, [open])

  const hits: SearchHit[] = useMemo(() => {
    if (!open) return []
    if (query.trim()) return searchPages(pages, query)
    return pages
      .filter((p) => p.deletedAt === null)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, RECENT)
      .map((p) => ({ id: p.id, title: p.title, snippet: '', titleMatch: true }))
  }, [open, pages, query])

  const active = Math.min(selected, Math.max(hits.length - 1, 0))
  const activeId = hits[active] ? `search-opt-${hits[active].id}` : undefined
  useEffect(() => {
    if (!activeId) return
    const el = document.getElementById(activeId)
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' })
  }, [activeId])

  if (!open) return null

  const choose = (hit: SearchHit | undefined) => {
    if (!hit) return
    onClose()
    navigate(`/page/${hit.id}`)
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSelected(Math.min(active + 1, hits.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSelected(Math.max(active - 1, 0))
    } else if (e.key === 'Enter') {
      if (e.nativeEvent.isComposing) return
      e.preventDefault()
      choose(hits[active])
    }
  }

  return (
    <div
      className="fx-backdrop fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-[12vh]"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search"
        onKeyDown={onKeyDown}
        className="fx-dialog w-full max-w-lg overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-xl dark:border-neutral-700 dark:bg-neutral-900"
      >
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => { setQuery(e.target.value); setSelected(0) }}
          placeholder="Search notes"
          aria-label="Search notes"
          role="combobox"
          aria-expanded={hits.length > 0}
          aria-controls={hits.length > 0 ? 'search-results' : undefined}
          aria-activedescendant={activeId}
          className="w-full border-b border-neutral-200 bg-transparent px-4 py-3 text-base outline-none dark:border-neutral-700"
        />
        {hits.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-neutral-500">{ready ? 'No matching notes' : 'Loading notes…'}</p>
        ) : (
          <ul id="search-results" role="listbox" aria-label="Results" className="max-h-80 overflow-y-auto p-1">
            {hits.map((hit, i) => (
              <li
                key={hit.id}
                id={`search-opt-${hit.id}`}
                role="option"
                aria-selected={i === active}
                onMouseMove={() => setSelected(i)}
                onClick={() => choose(hit)}
                className={`cursor-pointer rounded px-3 py-2 ${i === active ? 'bg-neutral-200 dark:bg-neutral-800' : ''}`}
              >
                <div className="truncate text-sm font-medium">{hit.title || 'Untitled'}</div>
                {hit.snippet && <div className="truncate text-xs text-neutral-500">{hit.snippet}</div>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

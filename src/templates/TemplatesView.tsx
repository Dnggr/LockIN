import { useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { ConfirmDelete } from '../motivation/ConfirmDelete'
import { usePagesStore } from '../notes/pagesStore'
import { EmailDrafts } from './EmailDrafts'
import { BUILTIN_NOTE_TEMPLATES, type NoteTemplate } from './noteTemplates'
import { OjtLog } from './OjtLog'
import { trashTemplate, useTemplate as createFromTemplate } from './templatesRepo'
import { useTemplatesStore } from './templatesStore'
import { tabKeys } from '../ui/tabKeys'

const btn = 'rounded border border-neutral-300 px-3 py-1 text-sm hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const id = `tpl-${title.replace(/\s+/g, '-').toLowerCase()}`
  return (
    <section aria-labelledby={id} className="space-y-3">
      <h2 id={id} className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  )
}

function NoteTemplates() {
  const navigate = useNavigate()
  const templates = useTemplatesStore((s) => s.templates)
  const pages = usePagesStore((s) => s.pages)
  const own = templates
    .filter((t) => t.deletedAt == null)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.createdAt - b.createdAt)

  function use(t: NoteTemplate) {
    const roots = pages.filter((p) => p.parentId === null && p.deletedAt === null)
    const id = createFromTemplate(useTemplatesStore.getState().ctx(), t, roots)
    navigate(`/page/${id}`)
  }

  return (
    <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
      {[...BUILTIN_NOTE_TEMPLATES, ...own].map((t) => (
        <li key={t.id ?? t.name} className="flex items-center justify-between gap-3 py-2">
          <span>{t.name}</span>
          <span className="flex items-center gap-3">
            <button type="button" className={btn} onClick={() => use(t)}>Use</button>
            {t.id !== null && (
              <ConfirmDelete label={`Delete ${t.name}`} onConfirm={() => trashTemplate(useTemplatesStore.getState().ctx(), t.id as string)} />
            )}
          </span>
        </li>
      ))}
    </ul>
  )
}

const TABS = [
  { id: 'ojt', label: 'OJT hours log', body: () => <OjtLog /> },
  { id: 'email', label: 'Email drafts', body: () => <EmailDrafts /> },
  { id: 'notes', label: 'Note templates', body: () => <NoteTemplates /> },
] as const
type TabId = (typeof TABS)[number]['id']
const TAB_KEY = 'lockin.templates.tab'

function readTab(): TabId {
  try {
    const v = localStorage.getItem(TAB_KEY)
    return TABS.find((t) => t.id === v)?.id ?? 'ojt'
  } catch { return 'ojt' }
}

export function TemplatesView() {
  const [tab, setTab] = useState<TabId>(readTab)
  const current = TABS.find((t) => t.id === tab)!
  const choose = (id: TabId) => {
    setTab(id)
    try { localStorage.setItem(TAB_KEY, id) } catch { /* private mode: the choice just isn't remembered */ }
  }
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])
  const onTabKey = (e: React.KeyboardEvent<HTMLButtonElement>, i: number) => {
    if (e.target !== e.currentTarget) return
    const next = tabKeys(e, i, TABS.length)
    if (next === null) return
    e.preventDefault()
    choose(TABS[next].id)
    tabRefs.current[next]?.focus()
  }
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-6 py-8">
      <h1 className="text-2xl font-bold">Templates</h1>
      <div role="tablist" aria-label="Templates" className="no-scrollbar flex gap-1 overflow-x-auto overflow-y-hidden border-b border-neutral-200 dark:border-neutral-800">
        {TABS.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => { tabRefs.current[i] = el }}
            tabIndex={t.id === tab ? 0 : -1}
            onKeyDown={(e) => onTabKey(e, i)}
            type="button"
            role="tab"
            id={`templates-tab-${t.id}`}
            aria-selected={t.id === tab}
            aria-controls="templates-panel"
            onClick={() => choose(t.id)}
            className={`whitespace-nowrap border-b-2 px-2 py-1.5 text-sm sm:px-3 ${
              t.id === tab ? 'border-blue-600 font-medium' : 'border-transparent text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="templates-panel" aria-labelledby={`templates-tab-${tab}`}>
        <Section title={current.label}>{current.body()}</Section>
      </div>
    </div>
  )
}

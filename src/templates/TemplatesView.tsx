import { useNavigate } from 'react-router'
import { ConfirmDelete } from '../motivation/ConfirmDelete'
import { usePagesStore } from '../notes/pagesStore'
import { EmailDrafts } from './EmailDrafts'
import { BUILTIN_NOTE_TEMPLATES, type NoteTemplate } from './noteTemplates'
import { OjtLog } from './OjtLog'
import { trashTemplate, useTemplate as createFromTemplate } from './templatesRepo'
import { useTemplatesStore } from './templatesStore'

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
  const own = templates.filter((t) => t.deletedAt == null)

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

export function TemplatesView() {
  return (
    <div className="mx-auto max-w-3xl space-y-8 px-6 py-8">
      <h1 className="text-2xl font-bold">Templates</h1>
      <Section title="OJT hours log"><OjtLog /></Section>
      <Section title="Email drafts"><EmailDrafts /></Section>
      <Section title="Note templates"><NoteTemplates /></Section>
    </div>
  )
}

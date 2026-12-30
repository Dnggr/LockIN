import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { Link, useLocation, useMatch } from 'react-router'
import { isInJournal } from '../journal/journal'
import { usePagesStore } from '../notes/pagesStore'
import { Icon, type IconName } from '../ui/icons'
import { moves } from '../ui/motion'
import { useNotesPanel, isNotePath } from './notesPanel'
import { CALENDAR, MORE, SETTINGS, TASKS, type Place } from './places'

const item = 'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg'
const idle = 'text-neutral-600 hover:bg-neutral-200 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100'
const current = 'relative isolate text-blue-700 dark:text-blue-400'

/** Where the highlight was, on the screen. */
let lastTop: number | null = null

/** The box behind the current icon: it slides over from the one before. */
function Highlight() {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const { top, height } = ref.current!.getBoundingClientRect()
    // On a phone the strip is not shown.
    if (height === 0) return
    if (lastTop !== null && lastTop !== top && moves()) ref.current!.animate?.([{ transform: `translateY(${lastTop - top}px)` }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' })
    lastTop = top
  }, [])
  return <span ref={ref} aria-hidden="true" className="absolute inset-0 -z-10 rounded-lg bg-neutral-200 dark:bg-neutral-800" />
}

function StripLink({ to, icon, label, active, onClick }: { to: string; icon: IconName; label: string; active: boolean; onClick?(): void }) {
  const ref = useRef<HTMLAnchorElement>(null)
  // A low window scrolls the strip: keep the page's own icon in sight.
  useEffect(() => { if (active) ref.current?.scrollIntoView?.({ block: 'nearest' }) }, [active])
  return (
    <Link ref={ref} to={to} title={label} aria-current={active ? 'page' : undefined} onClick={onClick} className={`${item} ${active ? current : idle}`}>
      {active && <Highlight />}
      <Icon name={icon} />
      <span className="sr-only">{label}</span>
    </Link>
  )
}

export function StripButton({ icon, label, title = label, expanded, disabled, onClick }: {
  icon: IconName; label: string; title?: string; expanded?: boolean; disabled?: boolean; onClick(): void
}) {
  return (
    <button type="button" aria-label={label} title={title} aria-expanded={expanded} disabled={disabled} onClick={onClick} className={`${item} ${idle} disabled:opacity-50`}>
      <Icon name={icon} />
    </button>
  )
}

/** Every place as an icon, named by its tooltip. `children` sit at the bottom, above Settings. */
export function IconStrip({ onSearch, children, status }: { onSearch(): void; children?: ReactNode; status: ReactNode }) {
  const { pathname } = useLocation()
  const pages = usePagesStore((s) => s.pages)
  const note = useMatch('/page/:id/*')
  const inJournal = pathname === '/journal' || isInJournal(pages, note?.params.id)
  const { hidden, setHidden } = useNotesPanel()
  const inNotes = isNotePath(pathname)
  const place = ([to, icon, label]: Place) => <StripLink key={to} to={to} icon={icon} label={label} active={pathname === to || pathname.startsWith(`${to}/`)} />
  return (
    <div className="flex w-13 shrink-0 flex-col items-center border-r border-neutral-200 bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900">
      <div className="no-scrollbar flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto py-2">
        <StripButton icon="search" label="Search" title="Search (Ctrl+K)" onClick={onSearch} />
        {place(['/today', 'today', 'Today'])}
        <StripLink to="/notes" icon="notes" label="Notes" active={inNotes && !inJournal} onClick={() => setHidden(false)} />
        <StripLink to="/journal" icon="journal" label="Journal" active={inJournal} />
        {[TASKS, CALENDAR, ...MORE].map(place)}
      </div>
      <div className="flex w-full shrink-0 flex-col items-center gap-1 border-t border-neutral-200 py-2 dark:border-neutral-800">
        {inNotes && pathname !== '/notes' && (
          <StripButton icon="panel" label={hidden ? 'Show notes list' : 'Hide notes list'} expanded={!hidden} onClick={() => setHidden(!hidden)} />
        )}
        {children}
        {place(SETTINGS)}
        {status}
      </div>
    </div>
  )
}

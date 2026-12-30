import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router'
import { FocusBar } from '../focus/FocusBar'
import { startFocusSound, useSoundStore } from '../focus/sounds'
import { useTimerStore } from '../focus/timerStore'
import { isLocalMode } from '../firebase/mode'
import { useOpenJournal } from '../journal/useOpenJournal'
import { useAutoBackup } from '../local/autoBackup'
import { MoveLocalDataBanner } from '../local/MoveLocalData'
import { noteFocusPending } from '../notes/noteFocus'
import { PageTree, useNewRootPage } from '../notes/PageTree'
import { SearchDialog } from '../notes/SearchDialog'
import { usePagesStore } from '../notes/pagesStore'
import { syncTracker } from '../sync/index'
import { SyncBadge, useSyncStatus } from '../sync/SyncBadge'
import { TodayView } from '../today/TodayView'
import { useSundayAutoOpen } from '../review/useSundayAutoOpen'
import { usePendingNoteRecovery } from '../notes/usePendingNoteRecovery'
import { useCaptureRequests } from './captureRequests'
import { IconStrip, StripButton } from './IconStrip'
import { useIncoming } from './incoming'
import { panelShown, useNotesPanel } from './notesPanel'
import { MORE, SETTINGS } from './places'
import { UpdateCard } from './UpdateCard'
import { isBusy, startUpdate, useUpdateStore } from './updateStore'
import {
  CalendarView, FocusView, HealthView, MotivationView, NoteView, preloadWhenIdle, ReviewView, SettingsView, StatsView,
  TasksView, TemplatesView, TrashView, VersionHistoryView,
} from './screens'
import { Icon } from '../ui/icons'
import { ShortcutsSheet } from '../ui/ShortcutsSheet'
import { Toaster } from '../ui/Toaster'
import { createShortcutHandler } from '../ui/shortcuts'

function Badge() {
  const status = useSyncStatus(syncTracker)
  return (
    <div aria-label="Sync status">
      <SyncBadge status={status} onRetry={() => syncTracker.retry()} />
    </div>
  )
}

/** The strip has room for a dot only. */
function StripStatus() {
  const status = useSyncStatus(syncTracker)
  return (
    <div aria-label="Sync status" className="flex h-6 items-center">
      <SyncBadge compact status={status} onRetry={() => syncTracker.retry()} />
    </div>
  )
}

function StripUpdate() {
  const busy = useUpdateStore((s) => isBusy(s.state))
  return <StripButton icon="update" label="Update LockIN" disabled={busy} onClick={() => void startUpdate()} />
}

/** Says so above the page when the device is not syncing: on a phone always, elsewhere (the strip shows a dot) only for errors. */
function SyncNotice() {
  const status = useSyncStatus(syncTracker)
  if (status.kind !== 'offline' && status.kind !== 'error') return null
  return (
    <div aria-label="Sync notice" className={`border-b border-neutral-200 bg-neutral-50 px-4 py-1.5 dark:border-neutral-800 dark:bg-neutral-900 ${status.kind === 'error' ? '' : 'md:hidden'}`}>
      <SyncBadge status={status} onRetry={() => syncTracker.retry()} />
    </div>
  )
}

const navItem = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-2.5 rounded px-3 py-1.5 text-sm ${
    isActive
      ? 'bg-neutral-200 font-medium text-neutral-900 dark:bg-neutral-800 dark:text-white'
      : 'text-neutral-600 hover:bg-neutral-200 dark:text-neutral-400 dark:hover:bg-neutral-800'
  }`

/** Notes home: the phone's Notes tab (the tree itself), and the empty state. */
function NotesHome({ onSearch }: { onSearch(): void }) {
  const hasPages = usePagesStore((s) => s.pages.some((p) => p.deletedAt === null))
  // An empty cache is not proof of no pages until the server has answered.
  const serverSynced = usePagesStore((s) => s.serverSynced)
  const newRootPage = useNewRootPage()
  return (
    <>
      {/* Phone: the Notes tab is the tree itself. */}
      <div className="p-2 md:hidden">
        <button
          type="button"
          aria-label="Search"
          onClick={onSearch}
          className="mb-2 ml-auto flex h-9 w-9 items-center justify-center rounded text-neutral-600 hover:bg-neutral-200 dark:text-neutral-400 dark:hover:bg-neutral-800"
        >
          <Icon name="search" />
        </button>
        <PageTree />
      </div>
      <div className="flex flex-col items-center justify-center px-6 py-16 md:h-full">
        {hasPages ? (
          <p className="hidden text-neutral-500 md:block">Pick a page from the list.</p>
        ) : serverSynced ? (
          <button
            type="button"
            onClick={newRootPage}
            className="rounded bg-blue-600 px-4 py-2 text-white hover:bg-blue-500"
          >
            Create your first page
          </button>
        ) : null}
      </div>
    </>
  )
}

/** `/journal` finds or makes today's note and replaces itself with it. */
function JournalRoute() {
  const open = useOpenJournal()
  useEffect(() => {
    // Leaving /journal before the note is ready cancels the redirect.
    let cancelled = false
    open(() => cancelled)
    return () => { cancelled = true }
  }, [open])
  return null
}

function PageRoute() {
  const { id } = useParams()
  return id ? <NoteView pageId={id} /> : null
}

/** Which bottom tab owns a path: notes and their history belong to Notes, the pages listed under More to More. */
export function barTabFor(pathname: string): 'today' | 'notes' | 'tasks' | 'calendar' | 'more' | null {
  const first = pathname.split('/')[1] ?? ''
  if (first === 'today') return 'today'
  if (first === 'notes' || first === 'page' || first === 'journal') return 'notes'
  if (first === 'tasks') return 'tasks'
  if (first === 'calendar') return 'calendar'
  if (['more', 'focus', 'health', 'motivation', 'review', 'stats', 'templates', 'trash', 'settings'].includes(first)) return 'more'
  return null
}

function BarLink({ to, tab, children }: { to: string; tab: NonNullable<ReturnType<typeof barTabFor>>; children: string }) {
  const active = barTabFor(useLocation().pathname) === tab
  return (
    <Link to={to} aria-current={active ? 'page' : undefined} className={`flex flex-1 flex-col items-center justify-center gap-0.5 text-xs ${active ? 'font-semibold text-blue-600 dark:text-blue-400' : 'text-neutral-500 dark:text-neutral-400'}`}>
      <span className={active ? 'fx-bump' : ''}><Icon name={tab} /></span>
      {children}
    </Link>
  )
}

const moreItem = (state: { isActive: boolean }) => `${navItem(state)} min-h-11 !gap-3 !text-base`

/** Phone only: what the desktop sidebar holds below the tree. */
function More() {
  const busy = useUpdateStore((s) => isBusy(s.state))
  return (
    <div className="mx-auto max-w-xl space-y-4 px-6 py-8">
      <h1 className="text-2xl font-bold">More</h1>
      <nav className="space-y-1">
        <Link to="/journal" className={moreItem({ isActive: false })}><Icon name="journal" />Journal</Link>
        {[...MORE, SETTINGS].map(([to, icon, label]) => (
          <NavLink key={to} to={to} className={moreItem}><Icon name={icon} />{label}</NavLink>
        ))}
        <button type="button" disabled={busy} onClick={() => void startUpdate()} className={`${moreItem({ isActive: false })} w-full disabled:opacity-50`}><Icon name="update" />Update LockIN</button>
      </nav>
      <div className="px-3">
        <Badge />
      </div>
    </div>
  )
}

/**
 * Fade key: the first path segment, plus `history` for a note's history view. Moving between tasks
 * (/tasks/:id), pages (/page/:id) or review dates keeps the key, so the page is not remounted
 * (editor state survives) and the Tasks page does not refade when the open task changes.
 */
export function routeFadeKey(pathname: string): string {
  const [first = '', , third = ''] = pathname.split('/').filter(Boolean)
  return third ? `${first}/${third}` : first
}

export function AppShell() {
  useSundayAutoOpen()
  useCaptureRequests()
  useIncoming()
  usePendingNoteRecovery()
  useAutoBackup()
  // The notes list first: loading the editor at the same moment would hold it up.
  const notesLoaded = usePagesStore((s) => s.loaded)
  useEffect(() => (notesLoaded ? preloadWhenIdle() : undefined), [notesLoaded])
  const mainRef = useRef<HTMLElement>(null)
  const { pathname } = useLocation()
  const showPanel = panelShown(pathname, useNotesPanel((s) => s.hidden))
  useEffect(() => { if (mainRef.current) mainRef.current.scrollTop = 0 }, [pathname])
  // Focus noise and the end chime follow the timer; everything is freed on unmount (logout).
  useEffect(() => startFocusSound(useTimerStore, useSoundStore), [])
  const [searchOpen, setSearchOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [helpReturn, setHelpReturn] = useState<Element | null>(null)
  const navigate = useNavigate()
  const newNote = useNewRootPage()
  // The shortcut listener is registered once; it reads the latest callbacks from here.
  const live = useRef({ navigate, newNote })
  live.current = { navigate, newNote }
  useEffect(() => {
    const h = createShortcutHandler({
      go: (path) => live.current.navigate(path),
      newNote: () => live.current.newNote(),
      newTask: () => live.current.navigate('/tasks', { state: { focusAdd: true } }),
      showHelp: () => { setHelpReturn(null); setHelpOpen(true) },
      suspended: noteFocusPending,
    })
    window.addEventListener('keydown', h.handle)
    return () => {
      window.removeEventListener('keydown', h.handle)
      h.dispose()
    }
  }, [])
  useEffect(() => {
    // Capture phase on window, so it also fires while the editor has focus.
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key.toLowerCase() === 'k' || e.code === 'KeyK')) {
        e.preventDefault()
        e.stopPropagation()
        setHelpOpen(false)
        setSearchOpen(true)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
  return (
    <div className="safe-area flex h-[calc(100dvh-var(--titlebar-h))] bg-white text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
      {/* First tab stop. The app routes with #, so a plain anchor would navigate: focus the pane instead. */}
      <a
        href="#main"
        onClick={(e) => { e.preventDefault(); mainRef.current?.focus() }}
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-[calc(var(--titlebar-h)+0.5rem)] focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:shadow-lg dark:focus:bg-neutral-900"
      >
        Skip to content
      </a>
      <aside
        aria-label="Sidebar"
        className={`hidden shrink-0 md:flex ${showPanel ? 'border-r border-neutral-200 dark:border-neutral-800' : ''}`}
      >
        <IconStrip onSearch={() => setSearchOpen(true)} status={<StripStatus />}>
          <StripUpdate />
        </IconStrip>
        {/* Hidden, not removed: the tree keeps which branches are folded. */}
        <div hidden={!showPanel} className="w-60 overflow-y-auto bg-neutral-50 p-2 dark:bg-neutral-900/60">
          <PageTree />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <SyncNotice />
        {!isLocalMode() && <MoveLocalDataBanner />}
        <FocusBar />
        <main ref={mainRef} tabIndex={-1} className="min-h-0 outline-none flex-1 overflow-y-auto pb-(--bar-h) [scrollbar-gutter:stable] md:pb-0">
          <div key={routeFadeKey(pathname)} className={`fx-route ${/^(tasks|notes|calendar)\b/.test(routeFadeKey(pathname)) ? 'h-full' : 'min-h-full'}`}>
          <Routes>
            <Route path="/" element={<Navigate to="/today" replace />} />
            <Route path="/today" element={<TodayView />} />
            <Route path="/journal" element={<JournalRoute />} />
            <Route path="/notes" element={<NotesHome onSearch={() => setSearchOpen(true)} />} />
            <Route path="/page/:id" element={<PageRoute />} />
            <Route path="/page/:id/history" element={<VersionHistoryView />} />
            <Route path="/tasks/:id?" element={<TasksView />} />
            <Route path="/calendar" element={<CalendarView />} />
            <Route path="/focus" element={<FocusView />} />
            <Route path="/health" element={<HealthView />} />
            <Route path="/motivation" element={<MotivationView />} />
            <Route path="/review/:date?" element={<ReviewView />} />
            <Route path="/stats" element={<StatsView />} />
            <Route path="/templates" element={<TemplatesView />} />
            <Route path="/trash" element={<TrashView />} />
            <Route path="/settings" element={<SettingsView />} />
            <Route path="/more" element={<More />} />
            <Route path="*" element={<Navigate to="/today" replace />} />
          </Routes>
          </div>
        </main>
      </div>

      <nav
        aria-label="Bottom bar"
        className="bottom-bar fixed inset-x-0 bottom-0 flex border-t border-neutral-200 bg-white md:hidden dark:border-neutral-800 dark:bg-neutral-950"
      >
        <BarLink to="/today" tab="today">Today</BarLink>
        <BarLink to="/notes" tab="notes">Notes</BarLink>
        <BarLink to="/tasks" tab="tasks">Tasks</BarLink>
        <BarLink to="/calendar" tab="calendar">Calendar</BarLink>
        <BarLink to="/more" tab="more">More</BarLink>
      </nav>
      <SearchDialog open={searchOpen} onClose={() => setSearchOpen(false)} onShowShortcuts={(from) => { setHelpReturn(from); setHelpOpen(true) }} />
      <ShortcutsSheet open={helpOpen} returnTo={helpReturn} onClose={() => setHelpOpen(false)} />
      <UpdateCard />
      <Toaster />
    </div>
  )
}

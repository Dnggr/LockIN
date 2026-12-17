import { useCallback } from 'react'
import { useNavigate } from 'react-router'
import { requestNoteFocus } from '../notes/noteFocus'
import { usePagesStore } from '../notes/pagesStore'
import { usePrefsStore } from '../settings/prefsStore'
import { todayStr } from '../tasks/dates'
import { isOnline } from '../sync/index'
import { useTemplatesStore } from '../templates/templatesStore'
import { openJournal, resolveJournalTemplate } from './journal'

const WAIT_MS = 4000

interface Watchable { subscribe(fn: () => void): () => void }

/** Resolves once `ready(late)` holds. `late` turns true after a while, so a silent server cannot block it for good. */
function until(store: Watchable, ready: (late: boolean) => boolean): Promise<void> {
  if (ready(false)) return Promise.resolve()
  return new Promise((resolve) => {
    let late = false
    const check = () => { if (ready(late)) { clearTimeout(t); unsub(); resolve() } }
    const unsub = store.subscribe(check)
    const t = setTimeout(() => { late = true; check() }, WAIT_MS)
  })
}

/**
 * Returns a function that opens (creating if needed) today's journal note, replacing the current history entry.
 * The date is read when it is called. If `cancelled()` is true when the wait ends, nothing happens.
 */
export function useOpenJournal(): (cancelled?: () => boolean) => void {
  const navigate = useNavigate()
  return useCallback((cancelled?: () => boolean) => {
    const date = todayStr()
    // Never decide "missing" before the pages are known: an empty store would make a duplicate.
    const pagesKnown = until(usePagesStore, (late) => {
      const s = usePagesStore.getState()
      return s.loaded && (late || s.serverSynced || !isOnline())
    })
    // Prefs say which template; then, only if one is named, the templates must be there. A silent listener falls back to Blank.
    const prefsKnown = until(usePrefsStore, (late) => late || usePrefsStore.getState().loaded)
    const templatesKnown = prefsKnown.then(() =>
      until(useTemplatesStore, (late) => late || useTemplatesStore.getState().loaded || usePrefsStore.getState().prefs.journalTemplate === 'blank'),
    )
    void Promise.all([pagesKnown, templatesKnown]).then(() => {
      if (cancelled?.()) return
      const { pages, ctx } = usePagesStore.getState()
      const content = resolveJournalTemplate(usePrefsStore.getState().prefs.journalTemplate, useTemplatesStore.getState().templates)
      const id = openJournal(ctx(), pages, date, content)
      requestNoteFocus(id, 'body')
      navigate(`/page/${id}`, { replace: true })
    })
  }, [navigate])
}

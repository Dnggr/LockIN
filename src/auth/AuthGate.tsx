import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react'
import { isLocalMode, LOCAL_UID } from '../firebase/mode'
import { useFocusStore } from '../focus/focusStore'
import { useHealthStore } from '../health/healthStore'
import { useEventsStore } from '../calendar/eventsStore'
import { useMotivationStore } from '../motivation/motivationStore'
import { usePagesStore } from '../notes/pagesStore'
import { getPlatform } from '../platform'
import { clearAndroidReminders, startAndroidReminders } from '../reminders/androidReminders'
import { startReminderSync } from '../reminders/reminderSync'
import { usePrefsStore } from '../settings/prefsStore'
import { useTasksStore } from '../tasks/tasksStore'
import { useHoursStore } from '../templates/hoursStore'
import { useTemplatesStore } from '../templates/templatesStore'
import { usePurgeOnStart } from '../trash/usePurgeOnStart'
import { startAuthWatch } from './authHealth'
import { useAuthUser } from './authService'
import { LoginScreen } from './LoginScreen'

export function AuthGate({ children }: { children: ReactNode }) {
  return isLocalMode() ? <PagesSession uid={LOCAL_UID}>{children}</PagesSession> : <CloudGate>{children}</CloudGate>
}

function CloudGate({ children }: { children: ReactNode }) {
  const { user, ready } = useAuthUser()
  useEffect(() => startAuthWatch(), [])
  const signedOut = ready && !user
  useEffect(() => {
    // Android keeps alarms after a logout or a revoked login: they belong to the old account.
    if (signedOut && getPlatform() === 'android') void clearAndroidReminders()
  }, [signedOut])
  if (!ready) return <div className="min-h-[calc(100dvh-var(--titlebar-h))] bg-neutral-950" />
  return user ? (
    <PagesSession key={user.uid} uid={user.uid}>
      {children}
    </PagesSession>
  ) : (
    <LoginScreen />
  )
}

/**
 * Starts the pages, tasks, events, health, motivation, templates, hours, focus and prefs stores (and, on Electron and Android, reminder sync) for the signed-in user. Children render only once start() has run,
 * so the sync badge never paints `Synced` before writes queued by an earlier session are known.
 * Until the first cache snapshot the tree is simply empty.
 */
function PagesSession({ uid, children }: { uid: string; children: ReactNode }) {
  const [started, setStarted] = useState(false)
  usePurgeOnStart(uid)
  useLayoutEffect(() => {
    const stops = [
      usePagesStore.getState().start(uid),
      useTasksStore.getState().start(uid),
      useEventsStore.getState().start(uid),
      useHealthStore.getState().start(uid),
      useMotivationStore.getState().start(uid),
      useTemplatesStore.getState().start(uid),
      useHoursStore.getState().start(uid),
      useFocusStore.getState().start(uid),
      usePrefsStore.getState().start(uid),
    ]
    if (getPlatform() === 'electron') stops.push(startReminderSync())
    if (getPlatform() === 'android') stops.push(startAndroidReminders())
    setStarted(true)
    return () => stops.forEach((stop) => stop())
  }, [uid])
  return started ? <>{children}</> : null
}
